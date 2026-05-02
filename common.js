// common.js - Updated with WebSocket and AI chat
const Auth = {
  tokenKey: 'fs_jwt',
  userKey:  'fs_user',
  getToken(){ return localStorage.getItem(this.tokenKey)||''; },
  getUser(){ try{ return JSON.parse(localStorage.getItem(this.userKey)||'{}'); }catch{ return {}; } },
  setSession(t,u){ localStorage.setItem(this.tokenKey,t); localStorage.setItem(this.userKey,JSON.stringify(u)); },
  clear(){ localStorage.removeItem(this.tokenKey); localStorage.removeItem(this.userKey); },
  isLoggedIn(){ return !!this.getToken(); },
  logout(){ this.clear(); location.href='/'; },
  async request(path, opts={}){
    const headers = opts.headers || {};
    const token = this.getToken();
    if(token) headers['Authorization'] = `Bearer ${token}`;
    if(!(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const res = await fetch(path, {...opts, headers});
    const data = await res.json().catch(()=>({ok:false,error:'Server error'}));
    if(res.status===401){ this.clear(); location.href='/auth'; }
    return data;
  }
};

// WebSocket Manager
const WSManager = {
  socket: null,
  connected: false,
  listeners: [],
  
  connect() {
    if (this.socket && this.connected) return;
    
    const protocol = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    const wsUrl = `${protocol}${window.location.host}/ws`;
    
    this.socket = new WebSocket(wsUrl);
    
    this.socket.onopen = () => {
      console.log('WebSocket connected');
      this.connected = true;
      // Authenticate
      this.socket.send(JSON.stringify({
        type: 'auth',
        token: Auth.getToken()
      }));
    };
    
    this.socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      this.listeners.forEach(listener => listener(data));
    };
    
    this.socket.onclose = () => {
      console.log('WebSocket disconnected, reconnecting in 5s...');
      this.connected = false;
      setTimeout(() => this.connect(), 5000);
    };
    
    this.socket.onerror = (error) => {
      console.error('WebSocket error:', error);
    };
  },
  
  addListener(callback) {
    this.listeners.push(callback);
  },
  
  disconnect() {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
      this.connected = false;
    }
  }
};

function toggleTheme(){
  const html = document.documentElement;
  const isDark = html.dataset.theme === 'dark';
  html.dataset.theme = isDark ? 'light' : 'dark';
  const ic = document.getElementById('themeIcon');
  const lb = document.getElementById('themeLbl');
  const tr = document.getElementById('tTrack');
  if(ic) ic.textContent = isDark ? '☀️' : '🌙';
  if(lb) lb.textContent = isDark ? 'Light' : 'Dark';
  if(tr) isDark ? tr.classList.add('on') : tr.classList.remove('on');
  localStorage.setItem('fs_theme', isDark ? 'light' : 'dark');
}

(function applyTheme(){
  const saved = localStorage.getItem('fs_theme') || 'dark';
  document.documentElement.dataset.theme = saved;
  window.addEventListener('DOMContentLoaded', ()=>{
    const ic = document.getElementById('themeIcon');
    const lb = document.getElementById('themeLbl');
    const tr = document.getElementById('tTrack');
    if(saved==='light'){
      if(ic) ic.textContent='☀️';
      if(lb) lb.textContent='Light';
      if(tr) tr.classList.add('on');
    }
  });
})();

function toggleMenu(){
  document.getElementById('mobileMenu')?.classList.toggle('open');
}

function toggleChat(){ 
  document.getElementById('chatWin')?.classList.toggle('open'); 
  // Clear typing indicator if any
  const msgs = document.getElementById('chatMsgs');
  if(msgs) {
    const typing = msgs.querySelector('.typing-indicator');
    if(typing) typing.remove();
  }
}

let lastMessageTime = 0;
const CHAT_RATE_LIMIT = 2000; // 2 seconds between messages

async function sendChat(){
  const inp = document.getElementById('chatIn');
  const msgs = document.getElementById('chatMsgs');
  const text = inp.value.trim(); 
  if(!text) return;
  
  // Rate limiting
  const now = Date.now();
  if (now - lastMessageTime < CHAT_RATE_LIMIT) {
    const waitMsg = document.createElement('div');
    waitMsg.className = 'cm bot';
    waitMsg.textContent = '⏳ Please wait a moment before sending another message.';
    msgs.appendChild(waitMsg);
    msgs.scrollTop = 9999;
    setTimeout(() => waitMsg.remove(), 3000);
    return;
  }
  lastMessageTime = now;
  
  inp.value='';
  const um=document.createElement('div'); 
  um.className='cm usr'; 
  um.textContent=text;
  msgs.appendChild(um); 
  msgs.scrollTop=9999;
  
  // Show typing indicator
  const typing = document.createElement('div');
  typing.className = 'cm bot typing-indicator';
  typing.innerHTML = '<span>●</span><span>●</span><span>●</span>';
  typing.style.cssText = 'display: flex; gap: 4px; align-items: center;';
  msgs.appendChild(typing);
  msgs.scrollTop = 9999;
  
  try {
    const user = Auth.getUser();
    const response = await Auth.request('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        message: text,
        role: user.role || 'analyst'
      })
    });
    
    typing.remove();
    
    const bm=document.createElement('div'); 
    bm.className='cm bot'; 
    bm.innerHTML = response.reply.replace(/\n/g, '<br>');
    msgs.appendChild(bm); 
    msgs.scrollTop=9999;
  } catch(error) {
    typing.remove();
    const errorMsg = document.createElement('div');
    errorMsg.className = 'cm bot';
    errorMsg.textContent = '⚠️ Sorry, I\'m having trouble connecting. Please try again.';
    msgs.appendChild(errorMsg);
    msgs.scrollTop = 9999;
  }
}

function spin(id, on){ document.getElementById(id)?.classList.toggle('on', on); }

function verdictClass(v){ return v==='FRAUD'?'b-fraud':v==='SUSPICIOUS'?'b-susp':'b-safe'; }
function verdictColor(v){ return v==='FRAUD'?'#ff4d4d':v==='SUSPICIOUS'?'#f5a623':'#10d97e'; }

function fmtResult(data){
  if(!data.ok) return '❌ Error: '+(data.error||'Unknown error');
  const v=data.verdict;
  let out=`Verdict : ${v}\nScore   : ${data.score}/100\n`;
  if(data.confidence!==undefined) out+=`Confidence: ${(data.confidence*100).toFixed(1)}%\n`;
  if(data.deepfakeIndicator!==undefined) out+=`Deepfake: ${data.deepfakeIndicator}\n`;
  if(data.shap){
    out+=`\nSHAP Breakdown:\n`;
    data.shap.forEach(s=>{ out+=`  ${s.feature.padEnd(13)}: ${s.impact.toFixed(1)} pts\n`; });
  }
  if(data.metadata && Object.keys(data.metadata).length){
    out+=`\nMetadata:\n`;
    Object.entries(data.metadata).slice(0,4).forEach(([k,val])=>{ out+=`  ${k}: ${val}\n`; });
  }
  out+=`\nIPFS  : ${data.ipfs_hash}\nBlock : ${data.block_hash}`;
  return out;
}

function setResult(id,data){
  const el=document.getElementById(id); if(!el) return;
  el.textContent=fmtResult(data);
  const v=data.verdict;
  el.className='result '+(v==='FRAUD'?'fraud':v==='SUSPICIOUS'?'susp':'safe');
}

function drawRing(canvasId, score, color){
  const el=document.getElementById(canvasId); if(!el) return;
  const ctx=el.getContext('2d');
  const cx=el.width/2, cy=el.height/2, r=cx-8;
  ctx.clearRect(0,0,el.width,el.height);
  ctx.beginPath(); ctx.arc(cx,cy,r,0,Math.PI*2);
  ctx.strokeStyle='rgba(59,139,255,.1)'; ctx.lineWidth=8; ctx.stroke();
  const end=(score/100)*Math.PI*2 - Math.PI/2;
  ctx.beginPath(); ctx.arc(cx,cy,r,-Math.PI/2,end);
  ctx.strokeStyle=color; ctx.lineWidth=8; ctx.lineCap='round'; ctx.stroke();
}

function animCounters(selector='[data-count]'){
  document.querySelectorAll(selector).forEach(el=>{
    const t=parseInt(el.dataset.count);
    let c=0; const step=t/(1800/16);
    const tm=setInterval(()=>{
      c=Math.min(c+step,t);
      el.textContent=t>1000?Math.floor(c).toLocaleString():Math.floor(c);
      if(c>=t) clearInterval(tm);
    },16);
  });
}

// Export for global use
window.Auth = Auth;
window.WSManager = WSManager;
window.toggleTheme = toggleTheme;
window.toggleMenu = toggleMenu;
window.toggleChat = toggleChat;
window.sendChat = sendChat;
window.spin = spin;
window.verdictClass = verdictClass;
window.verdictColor = verdictColor;
window.setResult = setResult;
window.drawRing = drawRing;
window.animCounters = animCounters;