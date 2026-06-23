/**
 * AI Querier — Dynamic multi-provider API caller.
 * 
 * Supports any OpenAI-compatible API. Users just paste their API keys
 * and the system auto-detects available providers.
 * 
 * Supported providers:
 * - Groq (console.groq.com)
 * - SambaNova (cloud.sambanova.ai)
 * - OpenRouter (openrouter.ai)
 * - Gemini via OpenAI-compat (generativelanguage.googleapis.com)
 * - Any custom OpenAI-compatible endpoint
 */

// Provider registry — all use OpenAI-compatible chat/completions format
const PROVIDER_REGISTRY = {
  groq: {
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'llama3-70b-8192'],
    defaultModel: 'llama-3.3-70b-versatile',
    rpmLimit: 30,
    delayMs: 2200,   // ~27 req/min to stay under 30 RPM
    icon: '⚡'
  },
  sambanova: {
    name: 'SambaNova',
    baseUrl: 'https://api.sambanova.ai/v1/chat/completions',
    models: ['Meta-Llama-3.3-70B-Instruct', 'Meta-Llama-3.1-8B-Instruct'],
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    rpmLimit: 240,
    delayMs: 300,    // ~200 req/min to stay safe under 240 RPM
    icon: '🚀'
  },
  openrouter: {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    models: ['openrouter/free'],
    defaultModel: 'openrouter/free',
    rpmLimit: 20,
    delayMs: 3500,
    icon: '🌐'
  },
  gemini: {
    name: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    models: ['gemini-2.5-flash', 'gemini-2.0-flash'],
    defaultModel: 'gemini-2.5-flash',
    rpmLimit: 10,
    delayMs: 6500,
    icon: '💎'
  },
  anthropic: {
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1/messages',
    models: ['claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022'],
    defaultModel: 'claude-3-5-sonnet-20241022',
    rpmLimit: 50,
    delayMs: 1200,
    icon: '🧠'
  },
  perplexity: {
    name: 'Perplexity',
    baseUrl: 'https://api.perplexity.ai/chat/completions',
    models: ['llama-3.1-sonar-large-128k-online', 'llama-3.1-sonar-small-128k-online'],
    defaultModel: 'llama-3.1-sonar-large-128k-online',
    rpmLimit: 20,
    delayMs: 3500,
    icon: '🧭'
  }
};

/**
 * Detect which providers are available based on provided API keys.
 * @param {Object} apiKeys - { groq: 'gsk_...', sambanova: 'key...', ... }
 * @returns {Array} Active provider configs with their keys
 */
function detectProviders(apiKeys) {
  const active = [];
  for (const [providerId, key] of Object.entries(apiKeys)) {
    if (!key || key.trim() === '') continue;
    const provider = PROVIDER_REGISTRY[providerId];
    if (provider) {
      active.push({ ...provider, id: providerId, apiKey: key.trim() });
    }
  }
  return active;
}

/**
 * Query a single provider with a single prompt.
 * @param {Object} provider - Provider config from detectProviders
 * @param {string} prompt - The prompt text
 * @param {string} [model] - Override model slug
 * @returns {Promise<{content: string, model: string, provider: string}>}
 */
async function queryProvider(provider, prompt, model) {
  const useModel = model || provider.defaultModel;
  
  let headers = {
    'Content-Type': 'application/json'
  };
  let body = {};
  const systemPrompt = 'You are a helpful business advisor. When recommending tools, products, or services, be specific — name real brands and products. Mention specific companies, platforms, and tools by name. Explain why you recommend them. If you know about pricing, customer reviews, or comparisons, include those details.';

  if (provider.id === 'anthropic') {
    headers['x-api-key'] = provider.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    body = {
      model: useModel,
      max_tokens: 1024,
      system: systemPrompt,
      messages: [{ role: 'user', content: prompt }]
    };
  } else {
    headers['Authorization'] = `Bearer ${provider.apiKey}`;
    if (provider.id === 'openrouter') {
      headers['HTTP-Referer'] = 'https://geo-audit-tool.local';
      headers['X-Title'] = 'GEO Audit Tool';
    }
    body = {
      model: useModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ],
      temperature: 0.7,
      max_tokens: 1024
    };
  }

  let url = provider.baseUrl;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000); // 30s timeout

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });

    clearTimeout(timeout);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`${provider.name} API error ${response.status}: ${errorText.slice(0, 200)}`);
    }

    const data = await response.json();
    let content = '';
    
    if (provider.id === 'anthropic') {
      content = data.content?.[0]?.text || '';
    } else {
      content = data.choices?.[0]?.message?.content || '';
    }

    return {
      content,
      model: useModel,
      provider: provider.name,
      providerId: provider.id
    };
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === 'AbortError') {
      throw new Error(`${provider.name} request timed out (30s)`);
    }
    throw err;
  }
}

/**
 * Sleep utility for rate limiting.
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Run a full audit — queries all active providers with all prompts.
 * 
 * @param {Object} params
 * @param {Array} params.prompts - Array of prompt objects from promptEngine
 * @param {Array} params.providers - Array of active provider configs
 * @param {number} params.runsPerPrompt - How many times to run each prompt per provider
 * @param {Function} params.onProgress - Callback for SSE progress updates
 * @returns {Promise<Array>} All raw responses
 */
async function runAudit({ prompts, providers, runsPerPrompt = 2, onProgress }) {
  const results = [];
  const totalCalls = prompts.length * providers.length * runsPerPrompt;
  let completedCalls = 0;
  let failedCalls = 0;

  onProgress({
    type: 'audit_start',
    totalCalls,
    totalPrompts: prompts.length,
    totalProviders: providers.length,
    runsPerPrompt,
    providerNames: providers.map(p => p.name)
  });

  for (const provider of providers) {
    let consecutiveRateLimits = 0;
    let providerExhausted = false;

    onProgress({
      type: 'provider_start',
      provider: provider.name,
      icon: provider.icon
    });

    for (const promptObj of prompts) {
      if (providerExhausted) {
        // Increment completed/failed counts for skipped prompts
        for (let run = 0; run < runsPerPrompt; run++) {
          failedCalls++;
          completedCalls++;
        }
        continue;
      }

      for (let run = 0; run < runsPerPrompt; run++) {
        if (providerExhausted) {
          failedCalls++;
          completedCalls++;
          continue;
        }

        try {
          onProgress({
            type: 'query_start',
            provider: provider.name,
            prompt: promptObj.prompt.slice(0, 80),
            stage: promptObj.stage,
            run: run + 1,
            completedCalls,
            totalCalls,
            pct: Math.round((completedCalls / totalCalls) * 100)
          });

          const result = await queryProvider(provider, promptObj.prompt);

          results.push({
            promptId: promptObj.id,
            prompt: promptObj.prompt,
            stage: promptObj.stage,
            response: result.content,
            model: result.model,
            provider: result.provider,
            providerId: result.providerId,
            run: run + 1,
            timestamp: new Date().toISOString()
          });

          completedCalls++;
          consecutiveRateLimits = 0; // Reset on success

          onProgress({
            type: 'query_done',
            provider: provider.name,
            prompt: promptObj.prompt.slice(0, 80),
            completedCalls,
            totalCalls,
            pct: Math.round((completedCalls / totalCalls) * 100),
            snippet: result.content.slice(0, 120)
          });

          // Rate limit delay
          await sleep(provider.delayMs);

        } catch (err) {
          failedCalls++;
          completedCalls++;

          const isRateLimit = err.message.includes('429') || err.message.toLowerCase().includes('rate limit');
          if (isRateLimit) {
            consecutiveRateLimits++;
          } else {
            consecutiveRateLimits = 0; // reset on other types of errors
          }

          onProgress({
            type: 'query_error',
            provider: provider.name,
            prompt: promptObj.prompt.slice(0, 80),
            error: err.message,
            completedCalls,
            totalCalls,
            pct: Math.round((completedCalls / totalCalls) * 100)
          });

          if (consecutiveRateLimits >= 3) {
            providerExhausted = true;
            onProgress({
              type: 'provider_exhausted',
              provider: provider.name,
              error: `Quota/Rate limit exhausted (3 consecutive 429s). Skipping remaining prompts for ${provider.name}.`
            });
          } else {
            // Wait longer after errors to avoid cascading failures
            await sleep(provider.delayMs * 2);
          }
        }
      }
    }

    onProgress({
      type: 'provider_done',
      provider: provider.name,
      exhausted: providerExhausted
    });
  }

  onProgress({
    type: 'audit_done',
    totalResults: results.length,
    failedCalls,
    totalCalls
  });

  return results;
}

module.exports = { PROVIDER_REGISTRY, detectProviders, queryProvider, runAudit, sleep };
