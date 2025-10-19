// server.js
// Minimal Express server with an optional proxy to a remote LLM inference endpoint.
// If no remote endpoint is configured, the server responds using a simple rule-based assistant.

const express = require('express');
const fetch = require('node-fetch');
const bodyParser = require('body-parser');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Optional remote LLM configuration:
// Set REMOTE_API_URL to an inference endpoint (e.g., Hugging Face inference API or your own LLM endpoint).
// Set REMOTE_API_KEY if the endpoint requires an API key.
// Example (Linux/macOS):
//   export REMOTE_API_URL="https://api-inference.huggingface.co/models/..."
//   export REMOTE_API_KEY="hf_xxx"
const REMOTE_API_URL = process.env.REMOTE_API_URL || null;
const REMOTE_API_KEY = process.env.REMOTE_API_KEY || null;

app.use(bodyParser.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Basic health endpoint
app.get('/ping', (req, res) => res.json({ ok: true }));

// Primary chat endpoint: accepts { message: string, history?: [{role, content}], mode?: "local"|"remote" }
app.post('/api/chat', async (req, res) => {
  const { message, history = [], mode = 'local' } = req.body || {};

  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'message is required (string)' });
  }

  // If mode is remote and REMOTE_API_URL is configured, proxy to remote LLM.
  if (mode === 'remote' && REMOTE_API_URL) {
    try {
      // Example payload for Hugging Face Inference API (text generation)
      // Adjust according to your remote endpoint's expected format.
      const payload = { inputs: buildPromptFromHistory(history, message) };

      const headers = {
        'Content-Type': 'application/json'
      };
      if (REMOTE_API_KEY) headers['Authorization'] = `Bearer ${REMOTE_API_KEY}`;

      const r = await fetch(REMOTE_API_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        timeout: 20000
      });

      if (!r.ok) {
        const txt = await r.text();
        console.error('Remote API error:', r.status, txt);
        // fallback to local assistant
        const fallback = localAssistantResponse(message, history);
        return res.json({ response: fallback, source: 'fallback-local', remoteStatus: r.status });
      }

      const json = await r.json();

      // For Hugging Face text-generation, response might be [{ generated_text: "..." }] or {generated_text: "..."}
      let text = '';
      if (Array.isArray(json) && json[0] && json[0].generated_text) {
        text = json[0].generated_text;
        // If model returns entire prompt + completion, try to strip prompt (best-effort).
        const prompt = buildPromptFromHistory(history, message);
        if (text.startsWith(prompt)) text = text.slice(prompt.length).trim();
      } else if (json.generated_text) {
        text = json.generated_text;
      } else if (json.error) {
        throw new Error('Remote API error: ' + json.error);
      } else {
        text = JSON.stringify(json);
      }

      return res.json({ response: text, source: 'remote' });
    } catch (err) {
      console.error('Remote request failed:', err);
      const fallback = localAssistantResponse(message, history);
      return res.json({ response: fallback, source: 'fallback-local', error: String(err) });
    }
  }

  // Default: local assistant
  const reply = localAssistantResponse(message, history);
  return res.json({ response: reply, source: 'local' });
});

function buildPromptFromHistory(history, lastMessage) {
  // Build a simple prompt with conversation history for remote models that accept a single text prompt.
  // Format: User: ... Assistant: ...
  let prompt = '';
  for (const turn of history) {
    if (turn.role === 'user') prompt += `User: ${turn.content}\n`;
    else prompt += `Assistant: ${turn.content}\n`;
  }
  prompt += `User: ${lastMessage}\nAssistant:`;
  return prompt;
}

function localAssistantResponse(message, history) {
  // Simple rule-based assistant:
  const m = message.trim().toLowerCase();

  // Greetings
  if (/^(hi|hello|hey|yo|howdy)\b/.test(m)) {
    return "Hello! I'm the free assistant. Ask me anything — e.g., 'help', 'time', 'joke', or 'summarize: <text>'.";
  }

  // Help
  if (m === 'help' || /what can you do/.test(m)) {
    return "I can: 1) answer simple questions, 2) summarize short text (send 'summarize: <text>'), 3) tell a joke, 4) show current time. Use 'mode:remote' to enable optional remote LLM if configured on the server.";
  }

  // Time
  if (m === 'time' || /what.*time/.test(m)) {
    return `Current server time is ${new Date().toLocaleString()}.`;
  }

  // Joke
  if (m.includes('joke')) {
    return "Why do programmers prefer dark mode? Because light attracts bugs! 😄";
  }

  // Summarize: accepts "summarize: <text>"
  if (m.startsWith('summarize:')) {
    const txt = message.slice(message.indexOf(':') + 1).trim();
    if (!txt) return "Please provide text to summarize after 'summarize:'.";
    return summarizeText(txt);
  }

  // Simple Q/A fallback using pattern matching
  if (m.includes('weather')) {
    return "I can't fetch live weather (no external API configured). Try asking 'What can you do' or enable a remote LLM.";
  }

  if (m.endsWith('?')) {
    // Basic factual-ish answers
    if (m.includes('capital of france') || m.includes('capital of france?')) return "The capital of France is Paris.";
    if (m.includes('who is the president of the united states') || m.includes('president of the united states')) {
      return "I don't fetch live political info in local mode. If you need up-to-date answers, configure a remote LLM endpoint.";
    }
  }

  // If message appears to ask for code snippet
  if (m.includes('code') || m.includes('javascript') || m.includes('python')) {
    return "I can help with code — describe the task. For longer or up-to-date answers, consider enabling a remote LLM.";
  }

  // Default fallback
  return "Sorry — I don't have a specific answer for that offline. Try rephrasing, ask for 'help', or enable a remote LLM in server config to get more powerful responses.";
}

function summarizeText(text) {
  // Very simple extractive summarizer: return first 1-2 sentences or a short truncated text.
  const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
  if (sentences.length >= 2) {
    return sentences.slice(0, 2).join(' ').trim();
  }
  if (text.length > 200) return text.slice(0, 197).trim() + '...';
  return text;
}

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  if (!REMOTE_API_URL) {
    console.log('REMOTE_API_URL not configured — running in 100% local assistant mode.');
  } else {
    console.log('REMOTE_API_URL configured — remote mode available.');
  }
});
