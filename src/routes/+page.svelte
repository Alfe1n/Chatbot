<svelte:head>
  <title>Gemini Chatbot</title>
  <meta
    name="description"
    content="AI chatbot using SvelteKit and Google Gemini API"
  />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link
    href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;700&family=IBM+Plex+Sans:wght@400;500&display=swap"
    rel="stylesheet"
  />
</svelte:head>

<script>
  const chatHistory = [];
  const backendOptions = [
    { value: 'gemini', label: 'Gemini Direct' },
    { value: 'openrouter', label: 'OpenRouter' }
  ];
  const openRouterProviders = [
    { value: 'auto', label: 'Auto' },
    { value: 'openai', label: 'OpenAI' },
    { value: 'anthropic', label: 'Anthropic' },
    { value: 'google', label: 'Google' },
    { value: 'together', label: 'Together' }
  ];
  const openRouterModels = [
    { value: 'google/gemma-4-26b-a4b-it:free', label: 'Gemma 4 26B (Free)' },
    { value: 'google/gemma-4-31b-it:free', label: 'Gemma 4 31B (Free)' },
    { value: 'openai/gpt-oss-20b:free', label: 'GPT-OSS 20B (Free)' },
    { value: 'qwen/qwen3-coder:free', label: 'Qwen3 Coder (Free)' }
  ];

  let message = '';
  let isLoading = false;
  let chatBox;
  let backendMode = 'gemini';
  let openRouterProvider = 'auto';
  let openRouterModel = 'google/gemma-4-26b-a4b-it:free';

  let messages = [
    {
      role: 'bot',
      text: 'Hello! I am your chatbot assistant.'
    }
  ];

  async function handleSubmit(event) {
    event.preventDefault();

    const trimmed = message.trim();
    if (!trimmed || isLoading) {
      return;
    }

    const userMessage = { role: 'user', text: trimmed };
    messages = [...messages, userMessage];
    chatHistory.push(userMessage);

    message = '';
    isLoading = true;

    const loadingBubble = {
      role: 'bot',
      text: backendMode === 'openrouter' ? 'OpenRouter is typing...' : 'Gemini is typing...',
      loading: true
    };
    messages = [...messages, loadingBubble];
    await scrollToBottom();

    try {
      const response = await fetch('/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message: trimmed,
          backendMode,
          openRouterProvider,
          openRouterModel
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Something went wrong.');
      }

      const botMessage = { role: 'bot', text: data.reply };
      chatHistory.push(botMessage);

      messages = messages.filter((item) => !item.loading);
      messages = [...messages, botMessage];
    } catch (error) {
      const errorMessage = { role: 'bot', text: `Error: ${error.message}` };
      chatHistory.push(errorMessage);

      messages = messages.filter((item) => !item.loading);
      messages = [...messages, errorMessage];
    } finally {
      isLoading = false;
      await scrollToBottom();
    }
  }

  async function scrollToBottom() {
    await Promise.resolve();
    if (chatBox) {
      chatBox.scrollTop = chatBox.scrollHeight;
    }
  }
</script>

<main class="app-shell">
  <header class="chat-header">
    <h1>AI Chatbot</h1>
    <p>Choose backend and provider, then chat in real time.</p>

    <div class="route-controls">
      <label>
        Backend
        <select bind:value={backendMode} disabled={isLoading}>
          {#each backendOptions as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>

      <label>
        OpenRouter Provider
        <select bind:value={openRouterProvider} disabled={isLoading || backendMode !== 'openrouter'}>
          {#each openRouterProviders as provider}
            <option value={provider.value}>{provider.label}</option>
          {/each}
        </select>
      </label>

      <label>
        OpenRouter Model (Free Only)
        <select bind:value={openRouterModel} disabled={isLoading || backendMode !== 'openrouter'}>
          {#each openRouterModels as model}
            <option value={model.value}>{model.label}</option>
          {/each}
        </select>
      </label>
    </div>
  </header>

  <section class="chat-box" bind:this={chatBox} aria-live="polite">
    {#each messages as item}
      <div class={`message ${item.role} ${item.loading ? 'loading' : ''}`}>{item.text}</div>
    {/each}
  </section>

  <form class="chat-form" on:submit={handleSubmit} autocomplete="off">
    <input
      type="text"
      bind:value={message}
      placeholder="Type your message..."
      maxlength="2000"
      required
      disabled={isLoading}
    />
    <button type="submit" disabled={isLoading}>
      {#if isLoading}
        Sending...
      {:else}
        Send
      {/if}
    </button>
  </form>
</main>

<style>
  :global(body) {
    margin: 0;
    min-height: 100vh;
    font-family: 'IBM Plex Sans', 'Segoe UI', sans-serif;
    color: #1f2a37;
    background: radial-gradient(circle at 15% 15%, #fff8e7 0%, transparent 45%),
      linear-gradient(145deg, #f3efe4, #d8e7f8);
    display: grid;
    place-items: center;
    padding: 20px;
    box-sizing: border-box;
  }

  :global(*) {
    box-sizing: border-box;
  }

  .app-shell {
    width: min(920px, 100%);
    height: min(88vh, 760px);
    background: #ffffff;
    border: 1px solid #d4dbe3;
    border-radius: 20px;
    box-shadow: 0 24px 50px rgba(22, 44, 62, 0.16);
    display: grid;
    grid-template-rows: auto 1fr auto;
    overflow: hidden;
  }

  .chat-header {
    padding: 18px 22px;
    border-bottom: 1px solid #d4dbe3;
    background: linear-gradient(120deg, #eef6ff, #fff9ea);
  }

  .chat-header h1 {
    margin: 0;
    font-family: 'Space Grotesk', 'Segoe UI', sans-serif;
    font-size: 1.25rem;
    letter-spacing: 0.02em;
  }

  .chat-header p {
    margin: 6px 0 0;
    color: #5f6c7a;
    font-size: 0.95rem;
  }

  .route-controls {
    margin-top: 12px;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .route-controls label {
    display: grid;
    gap: 6px;
    font-size: 0.8rem;
    color: #3e4a56;
  }

  .route-controls select {
    border: 1px solid #c7d2de;
    border-radius: 9px;
    padding: 9px 10px;
    background: #ffffff;
    color: #1f2a37;
    font-size: 0.9rem;
  }

  .chat-box {
    padding: 22px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .message {
    max-width: 78%;
    padding: 12px 14px;
    border-radius: 14px;
    line-height: 1.45;
    font-size: 0.98rem;
    word-wrap: break-word;
    animation: pop-in 0.2s ease;
  }

  .message.user {
    align-self: flex-end;
    background: #1f8a70;
    color: #ffffff;
    border-bottom-right-radius: 4px;
  }

  .message.bot {
    align-self: flex-start;
    background: #eceff3;
    color: #1f2a37;
    border-bottom-left-radius: 4px;
  }

  .message.loading {
    font-style: italic;
    color: #5f6c7a;
  }

  .chat-form {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 10px;
    padding: 14px;
    border-top: 1px solid #d4dbe3;
    background: #fbfcff;
  }

  .chat-form input {
    width: 100%;
    border: 1px solid #c7d2de;
    border-radius: 10px;
    padding: 11px 12px;
    font-size: 1rem;
    outline: none;
  }

  .chat-form input:focus {
    border-color: #5d9bd9;
    box-shadow: 0 0 0 3px rgba(93, 155, 217, 0.2);
  }

  .chat-form button {
    border: none;
    border-radius: 10px;
    background: #0b6e99;
    color: #fff;
    padding: 0 18px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.2s ease;
  }

  .chat-form button:hover:not(:disabled) {
    background: #095a7d;
  }

  .chat-form button:disabled {
    cursor: not-allowed;
    opacity: 0.65;
  }

  @keyframes pop-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (max-width: 640px) {
    :global(body) {
      padding: 10px;
    }

    .app-shell {
      height: 94vh;
      border-radius: 14px;
    }

    .message {
      max-width: 90%;
    }

    .chat-form {
      grid-template-columns: 1fr;
    }

    .route-controls {
      grid-template-columns: 1fr;
    }

    .chat-form button {
      padding: 12px;
    }
  }
</style>
