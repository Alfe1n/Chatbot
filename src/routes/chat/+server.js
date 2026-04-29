import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeModelName(model) {
  return model.replace(/^models\//, '').trim();
}

function shouldRetry(statusCode, message) {
  const text = (message || '').toLowerCase();
  return (
    statusCode === 429 ||
    statusCode === 503 ||
    text.includes('high demand') ||
    text.includes('resource exhausted') ||
    text.includes('temporarily unavailable')
  );
}

function normalizeOpenRouterProvider(provider) {
  const allowed = new Set(['auto', 'openai', 'anthropic', 'google', 'together']);
  const normalized = (provider || 'auto').toLowerCase().trim();
  return allowed.has(normalized) ? normalized : 'auto';
}

function normalizeOpenRouterModel(model) {
  return (model || '').trim().toLowerCase();
}

function isFreeOpenRouterModel(model) {
  return normalizeOpenRouterModel(model).endsWith(':free');
}

function normalizeApiKey(value) {
  return (value || '').trim().replace(/^['"]|['"]$/g, '');
}

function extractOpenRouterText(data) {
  const content = data?.choices?.[0]?.message?.content;

  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => item?.text || '')
      .join('')
      .trim();
  }

  return '';
}

async function requestOpenRouter({ fetch, message, provider, model }) {
  const openRouterApiKey = normalizeApiKey(env.OPENROUTER_API_KEY);
  const payload = {
    model,
    messages: [{ role: 'user', content: message }]
  };

  if (provider !== 'auto') {
    payload.provider = {
      order: [provider],
      allow_fallbacks: true
    };
  }

  let lastErrorStatus = 500;
  let lastErrorMessage = 'Failed to get a response from OpenRouter API.';

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openRouterApiKey}`,
        'HTTP-Referer': env.OPENROUTER_SITE_URL || 'http://localhost:3000',
        'X-Title': env.OPENROUTER_APP_NAME || 'SvelteKit Chatbot'
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (response.ok) {
      const text = extractOpenRouterText(data);
      return text || 'I could not generate a response right now. Please try again.';
    }

    lastErrorStatus = response.status;
    lastErrorMessage = data?.error?.message || 'Failed to get a response from OpenRouter API.';

    if (shouldRetry(lastErrorStatus, lastErrorMessage) && attempt < 2) {
      await sleep(600 * attempt);
      continue;
    }

    break;
  }

  throw new Error(JSON.stringify({ status: lastErrorStatus, message: lastErrorMessage }));
}

async function getAvailableFreeOpenRouterModels(fetchImpl) {
  const openRouterApiKey = normalizeApiKey(env.OPENROUTER_API_KEY);

  const response = await fetchImpl('https://openrouter.ai/api/v1/models', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${openRouterApiKey}`
    }
  });

  if (!response.ok) {
    return [];
  }

  const data = await response.json();
  return (data?.data || [])
    .map((item) => normalizeOpenRouterModel(item?.id || ''))
    .filter((id) => id && isFreeOpenRouterModel(id));
}

export async function POST({ request, fetch }) {
  try {
    const { message, backendMode, openRouterProvider, openRouterModel } = await request.json();

    if (!message || typeof message !== 'string' || !message.trim()) {
      return json(
        { error: 'Message is required and must be a non-empty string.' },
        { status: 400 }
      );
    }

    if (!env.GEMINI_API_KEY) {
      if (backendMode !== 'openrouter') {
        return json(
          { error: 'Server is missing a valid Gemini API key. Please check .env.' },
          { status: 500 }
        );
      }
    }

    if (backendMode === 'openrouter') {
      const openRouterApiKey = normalizeApiKey(env.OPENROUTER_API_KEY);

      if (!openRouterApiKey) {
        return json(
          { error: 'Server is missing OPENROUTER_API_KEY. Please check .env.' },
          { status: 500 }
        );
      }

      if (!openRouterApiKey.startsWith('sk-or-v1-')) {
        return json(
          {
            error:
              'OPENROUTER_API_KEY is invalid format. Use your OpenRouter key that starts with sk-or-v1-.'
          },
          { status: 400 }
        );
      }

      const provider = normalizeOpenRouterProvider(openRouterProvider);
      const requestedModel = normalizeOpenRouterModel(
        openRouterModel || env.OPENROUTER_MODEL || 'google/gemma-4-26b-a4b-it:free'
      );

      if (!isFreeOpenRouterModel(requestedModel)) {
        return json(
          {
            error:
              'Only free OpenRouter models are allowed in this app. Please choose a model with :free.'
          },
          { status: 400 }
        );
      }

      try {
        const reply = await requestOpenRouter({
          fetch,
          message: message.trim(),
          provider,
          model: requestedModel
        });
        return json({ reply });
      } catch (error) {
        let parsed = { status: 500, message: 'Failed to get a response from OpenRouter API.' };

        try {
          parsed = JSON.parse(error.message);
        } catch (_parseError) {
          // keep default parsed error
        }

        const messageText = (parsed.message || '').toLowerCase();

        if (messageText.includes('provider returned error') && provider !== 'auto') {
          try {
            const autoProviderReply = await requestOpenRouter({
              fetch,
              message: message.trim(),
              provider: 'auto',
              model: requestedModel
            });

            return json({ reply: autoProviderReply });
          } catch (_autoProviderError) {
            // Continue to model-level fallbacks below.
          }
        }

        if (messageText.includes('no endpoints found')) {
          const freeModels = await getAvailableFreeOpenRouterModels(fetch);
          const fallbackModel = freeModels.find((item) => item !== requestedModel);

          if (fallbackModel) {
            try {
              const fallbackReply = await requestOpenRouter({
                fetch,
                message: message.trim(),
                provider: 'auto',
                model: fallbackModel
              });

              return json({ reply: fallbackReply });
            } catch (_fallbackError) {
              // Continue returning original parsed error below.
            }
          }

          return json(
            {
              error:
                'Model free yang dipilih sedang tidak punya endpoint aktif di OpenRouter. Coba provider Auto atau ganti ke model free lain yang sedang available.'
            },
            { status: parsed.status || 503 }
          );
        }

        if (messageText.includes('provider returned error')) {
          const freeModels = await getAvailableFreeOpenRouterModels(fetch);

          for (const fallbackModel of freeModels) {
            if (fallbackModel === requestedModel) {
              continue;
            }

            try {
              const fallbackReply = await requestOpenRouter({
                fetch,
                message: message.trim(),
                provider: 'auto',
                model: fallbackModel
              });

              return json({ reply: fallbackReply });
            } catch (_fallbackProviderError) {
              // Try next free model.
            }
          }

          return json(
            {
              error:
                'Provider OpenRouter sedang error untuk model yang dipilih. Sistem sudah mencoba provider Auto dan model free lain, tapi belum berhasil. Coba lagi beberapa saat.'
            },
            { status: parsed.status || 503 }
          );
        }

        return json({ error: parsed.message }, { status: parsed.status || 500 });
      }
    }

    if (!env.GEMINI_API_KEY) {
      return json(
        { error: 'Server is missing a valid Gemini API key. Please check .env.' },
        { status: 500 }
      );
    }

    const primaryModel = normalizeModelName(env.GEMINI_MODEL || 'gemini-2.5-flash');
    const fallbackModels = (env.GEMINI_FALLBACK_MODELS || 'gemini-2.0-flash,gemini-flash-latest')
      .split(',')
      .map((item) => normalizeModelName(item))
      .filter(Boolean);
    const modelCandidates = [...new Set([primaryModel, ...fallbackModels])];

    const payload = {
      contents: [
        {
          parts: [{ text: message.trim() }]
        }
      ]
    };

    let lastErrorMessage = 'Failed to get a response from Gemini API.';
    let lastErrorStatus = 500;

    for (const model of modelCandidates) {
      const endpoint =
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;

      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const geminiResponse = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        const data = await geminiResponse.json();

        if (geminiResponse.ok) {
          const botText =
            data?.candidates?.[0]?.content?.parts?.[0]?.text ||
            'I could not generate a response right now. Please try again.';

          return json({ reply: botText });
        }

        lastErrorStatus = geminiResponse.status;
        lastErrorMessage = data?.error?.message || 'Failed to get a response from Gemini API.';

        if (shouldRetry(lastErrorStatus, lastErrorMessage) && attempt < 2) {
          await sleep(600 * attempt);
          continue;
        }

        // Stop early for non-transient errors, for example invalid API key or malformed request.
        if (!shouldRetry(lastErrorStatus, lastErrorMessage)) {
          return json({ error: lastErrorMessage }, { status: lastErrorStatus });
        }
      }
    }

    return json(
      {
        error:
          'Gemini is experiencing high demand right now. Please retry in a moment. This is usually temporary and not caused by your token being exhausted.'
      },
      { status: lastErrorStatus }
    );
  } catch (_error) {
    return json({ error: 'Unexpected server error while contacting Gemini API.' }, { status: 500 });
  }
}
