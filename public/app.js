// app.js - frontend logic for the assistant UI
const chat = document.getElementById('chat');
const form = document.getElementById('inputForm');
const input = document.getElementById('input');
const modeInputs = document.getElementsByName('mode');

let history = []; // simple client-side history (not persisted)

function appendMessage(text, who = 'assistant') {
  const div = document.createElement('div');
  div.className = 'msg ' + (who === 'user' ? 'user' : 'assistant');
  div.textContent = text;
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
}

function getSelectedMode() {
  for (const r of modeInputs) if (r.checked) return r.value;
  return 'local';
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  appendMessage(text, 'user');
  input.value = '';
  history.push({ role: 'user', content: text });

  appendMessage('Thinking...', 'assistant');
  const thinkingNode = chat.lastChild;

  try {
    const resp = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history, mode: getSelectedMode() })
    });
    const json = await resp.json();
    chat.removeChild(thinkingNode);
    const reply = json && json.response ? json.response : 'No response.';
    appendMessage(reply, 'assistant');
    history.push({ role: 'assistant', content: reply });
  } catch (err) {
    chat.removeChild(thinkingNode);
    appendMessage('Network error: ' + err.message, 'assistant');
  }
});

// quick starter message
appendMessage("Hi — I'm a free assistant running in your browser's site. Try 'help' or 'summarize: <text>'.", 'assistant');
