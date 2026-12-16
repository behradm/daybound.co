/**
 * The embed widget (spec §5.1, Daybound pt2): one `<script>` that puts a
 * booking page on a customer's site in one of five styles, plus the page-side
 * snippet that talks back to it.
 *
 *   inline    the booking page in the page, auto-height (the original style)
 *   button    a button in the page; click opens the page in a pop-up
 *   text      a text link in the page; click opens the pop-up
 *   badge     a floating pill button in a bottom corner → pop-up (Calendly's "pop-up widget")
 *   launcher  a round button in a bottom corner → a chat-style panel that first
 *             shows a teaser in the host's look, then the times (Intercom style)
 *
 * Plus `Daybound.open({...})` / `Daybound.close()` for a site's own buttons,
 * and `data-daybound-open` on any link. What each option mirrors, and where
 * Calendly/TimeTuna document it:
 * dev-docs/evidence/pt2-DBA_Looks_And_Embeds/2026_12_16-Embed_Options_Calendly_TimeTuna.md
 *
 * An iframe rather than injected markup, deliberately. The booking page is a
 * whole document with its own CSS, and dropping that into a customer's page
 * would inherit their cascade and their JavaScript — the widget would break
 * differently on every site that used it. The iframe also keeps the engine's
 * origin as the security boundary, which is what lets the dashboard cookie stay
 * `SameSite=Lax`: the embedded page carries no session by design (ADR-0005 §5),
 * so third-party cookie policy never enters the critical path.
 *
 * Messages. The booking page posts three: its height, the step it shows, and
 * "Escape was pressed" (key events inside an iframe never reach the parent).
 * The parent accepts a message only when ALL of these hold: it comes from the
 * Daybound origin, from one of the frames this script made, and it has the
 * expected shape — anything else on the page can postMessage too.
 *
 * Budget: the served script was capped at 2 KB when it only did the inline
 * style. Five styles, an accessible dialog (focus trap, Escape, focus
 * return) and the corner widgets' CSS do not fit in that; the cap is now
 * 8 KB uncompressed and 3.5 KB gzipped (test/core/embed-script.test.ts). It is
 * a third-party script on someone else's page, and that is still the whole
 * reason it must not grow into a framework: no dependencies, one global
 * (`window.Daybound`), nothing loaded until a visitor opens a pop-up.
 */

import { Hono } from 'hono'
import type { EnginePorts } from '../ports.js'
import type { EmbedStep } from './embed-options.js'

/** Height. The name predates Daybound; kept so a widget already cached on a site keeps resizing. */
export const EMBED_MESSAGE_TYPE = 'punctual:resize:1'
/** The step the embedded page shows (`EmbedStep`). */
export const EMBED_STEP_TYPE = 'daybound:step:1'
/** Escape pressed inside the embedded page. */
export const EMBED_CLOSE_TYPE = 'daybound:close:1'

/** Steps → the event name the parent page sees, as `daybound:<name>` on `window`. */
export const EMBED_EVENTS: Record<EmbedStep, string> = {
  profile: 'profile_viewed',
  teaser: 'teaser_viewed',
  calendar: 'page_viewed',
  confirm: 'time_selected',
  booked: 'booked',
}

/**
 * What the booking page runs so the parent can size the frame, follow the
 * flow, and close a pop-up on Escape.
 *
 * `targetOrigin` is `'*'`, which is correct here and would not be if this
 * carried anything private: the host page's origin is unknown by construction
 * (it is any customer's site), and the payload is a height, a step name or
 * nothing — no guest data, ever.
 */
export function embedPageSnippet(step: EmbedStep): string {
  return `(function(){
var P=window.parent;if(P===window)return;
var last=0;
function p(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);
if(h&&h!==last){last=h;P.postMessage({t:'${EMBED_MESSAGE_TYPE}',h:h},'*')}}
p();window.addEventListener('load',p);
if(window.ResizeObserver)new ResizeObserver(p).observe(document.documentElement);
else window.addEventListener('resize',p);
P.postMessage({t:'${EMBED_STEP_TYPE}',s:'${step}'},'*');
document.addEventListener('keydown',function(e){if(e.key==='Escape')P.postMessage({t:'${EMBED_CLOSE_TYPE}'},'*')})})()`
}

/** Ready to concatenate into a server-rendered page. */
export function embedPageScriptTag(step: EmbedStep): string {
  return `<script>${embedPageSnippet(step)}</script>`
}

/**
 * The widget's own CSS, injected once per page. `all:initial` first on every
 * element so the host site's `button{…}` or `iframe{…}` rules cannot reach in.
 * Everything is `position:fixed` or inside the script's own spot, so opening
 * a pop-up or the panel never moves the host page's content.
 */
const WIDGET_CSS =
  '.dbd-ov{all:initial;position:fixed;inset:0;z-index:2147483647;background:#0009;display:flex;align-items:center;justify-content:center}' +
  '.dbd-popup,.dbd-panel{all:initial;display:block;box-sizing:border-box;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 60px #0005}' +
  '.dbd-popup{position:relative;width:min(1000px,calc(100% - 40px));height:min(760px,calc(100% - 40px))}' +
  '.dbd-panel{position:fixed;z-index:2147483647;right:20px;bottom:92px;width:min(400px,calc(100% - 40px));height:min(680px,calc(100% - 120px))}' +
  '.dbd-panel.dbd-l{right:auto;left:20px}' +
  '.dbd-f{all:initial;display:block;border:0;width:100%;height:100%}' +
  '.dbd-x{all:initial;position:absolute;top:10px;right:10px;z-index:1;width:36px;height:36px;border-radius:50%;background:#000b;color:#fff;font:600 22px/36px system-ui,sans-serif;text-align:center;cursor:pointer}' +
  '.dbd-s{position:absolute;width:1px;height:1px;overflow:hidden}' +
  '.dbd-c{all:initial;position:fixed;z-index:2147483646;right:20px;bottom:20px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 6px 20px #0004;font:600 15px/1 system-ui,sans-serif}' +
  '.dbd-c.dbd-l{right:auto;left:20px}' +
  '.dbd-round{width:56px;height:56px;border-radius:50%}' +
  '.dbd-pill{height:48px;padding:0 22px;border-radius:24px}' +
  '.dbd-b{all:initial;display:inline-block;cursor:pointer;padding:12px 22px;border-radius:10px;font:600 15px/1.2 system-ui,sans-serif}' +
  '.dbd-x:focus-visible,.dbd-c:focus-visible,.dbd-b:focus-visible{outline:3px solid #2563eb;outline-offset:2px}' +
  '@media (max-width:640px){.dbd-popup,.dbd-panel{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;border-radius:0!important}}'

/** A calendar, drawn; static markup with no option values in it. */
const LAUNCHER_ICON =
  '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>'

/**
 * The script served at `/embed.js`.
 *
 * Usage on a customer's page (the dashboard's "Embed on your website" page
 * writes this for them):
 *
 * ```html
 * <script src="https://daybound.example/embed.js" data-url="https://daybound.example/serge/30min"
 *         data-style="launcher" data-color="#0e7c4c" async></script>
 * ```
 *
 * `data-user` + `data-event` still work in place of `data-url`. A `data-url`
 * on another origin is ignored: messages are only accepted from this one.
 */
export function embedScript(baseUrl: string): string {
  const origin = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl
  return `(function(w,d){'use strict';
if(!w.Daybound)w.Daybound=make();
var s=d.currentScript;
if(s&&s.dataset&&(s.dataset.url||s.dataset.user))w.Daybound.init(s.dataset,s);
function make(){
var B=${JSON.stringify(origin)},live=[],cur=null,n=0,stack={left:0,right:0},
EV=${JSON.stringify(EMBED_EVENTS)},
U=['utm_source','utm_medium','utm_campaign','utm_content','utm_term'],
C=['utmSource','utmMedium','utmCampaign','utmContent','utmTerm'];
var H=function(o,k){return Object.prototype.hasOwnProperty.call(o,k)},BM='Book a meeting';
function hex(v){return /^#[0-9a-fA-F]{6}$/.test(v||'')?v:''}
function on(c){var v=parseInt(c.slice(1),16);return((v>>16)*299+(v>>8&255)*587+(v&255)*114)/1000>=150?'#111':'#fff'}
function el(t,c){var e=d.createElement(t);if(c)e.className=c;return e}
function ready(f){d.body?f():d.addEventListener('DOMContentLoaded',f)}
function css(){if(d.getElementById('dbd-css'))return;var e=el('style');e.id='dbd-css';e.textContent=${JSON.stringify(WIDGET_CSS)};(d.head||d.documentElement).appendChild(e)}
function yes(v){return v===true||(typeof v==='string'&&v!=='false'&&v!=='0')}
function link(o,extra){
var u=o.url&&String(o.url).indexOf(B+'/')===0?String(o.url).split('#')[0]:o.user?B+'/'+encodeURIComponent(o.user)+(o.event?'/'+encodeURIComponent(o.event):''):'';
if(!u)return'';
var q=['embed=1'],p=o.prefill||{},a=p.answers||{},t=o.utm||{},l,k,i,tz=o.tz;
function add(k,v){if(v!=null&&v!=='')q.push(k+'='+encodeURIComponent(v))}
if(o.theme==='light'||o.theme==='dark')add('theme',o.theme);
if(yes(o.hideDetails))add('hide_details',1);
add('accent',hex(o.accent));add('bg',hex(o.background));
add('name',p.name||o.name);add('email',p.email||o.email);
for(k in a)if(H(a,k))add('q_'+k,a[k]);
try{l=new URLSearchParams(w.location.search)}catch(e){}
for(i=0;i<5;i++)add(U[i],o[C[i]]||t[C[i]]||t[U[i]]||(l&&l.get(U[i])));
if(!tz)try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){}
add('tz',tz);if(extra)q.push(extra);
return u+(u.indexOf('?')<0?'?':'&')+q.join('&')}
function frame(src,o){var f=el('iframe','dbd-f');f.src=src;f.title=o.title||'Booking page';f.setAttribute('frameborder','0');return f}
w.addEventListener('message',function(e){
var m=e.data,x,i;
if(e.origin!==B||!m||typeof m!=='object'||typeof m.t!=='string')return;
for(i=0;i<live.length;i++)if(live[i].f.contentWindow===e.source){x=live[i];break}
if(!x)return;
if(m.t===${JSON.stringify(EMBED_MESSAGE_TYPE)}){var h=m.h;if(x.r&&typeof h==='number'&&h>0&&h<20000&&h%1===0)x.f.style.height=h+'px'}
else if(m.t===${JSON.stringify(EMBED_STEP_TYPE)}){if(typeof m.s==='string'&&H(EV,m.s))fire(EV[m.s],x)}
else if(m.t===${JSON.stringify(EMBED_CLOSE_TYPE)}&&x.c)x.c()});
function fire(name,x){try{w.dispatchEvent(new CustomEvent('daybound:'+name,{detail:{url:x.u}}))}catch(e){}}
function dialog(src,o,kind,trigger,side,lift,done){
if(!src)return null;if(cur)cur.close();css();
var box=el('div','dbd-'+kind+(side==='left'?' dbd-l':'')),f=frame(src,o),x=el('button','dbd-x'),a=el('span','dbd-s'),b=el('span','dbd-s'),ov=null,me={},entry={f:f,u:src,c:close};
box.id='dbd-'+(++n);box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label',o.title||BM);
x.type='button';x.setAttribute('aria-label','Close');x.textContent='\\u00d7';x.onclick=function(){close()};
a.tabIndex=b.tabIndex=0;a.onfocus=function(){f.focus()};b.onfocus=function(){x.focus()};
box.appendChild(a);box.appendChild(x);box.appendChild(f);box.appendChild(b);
if(kind==='panel')box.style.bottom=(92+lift)+'px';
else{ov=el('div','dbd-ov');ov.appendChild(box);ov.onclick=function(e){if(e.target===ov)close()}}
function key(e){if(e.key==='Escape'||e.key==='Esc')close()}
function close(){if(cur!==me)return;cur=null;d.removeEventListener('keydown',key,true);var r=ov||box;if(r.parentNode)r.parentNode.removeChild(r);live.splice(live.indexOf(entry),1);if(done)done();if(trigger&&trigger.focus)trigger.focus()}
me.close=close;me.id=box.id;live.push(entry);d.addEventListener('keydown',key,true);d.body.appendChild(ov||box);cur=me;x.focus();return me}
function corner(o,style){
css();var side=o.position==='left'?'left':'right',lift=stack[side],c=hex(o.color)||'#0e7c4c',btn=el('button','dbd-c '+(style==='launcher'?'dbd-round':'dbd-pill')+(side==='left'?' dbd-l':'')),open=null,label=o.text||BM;
stack[side]+=72;btn.type='button';btn.style.background=c;btn.style.color=hex(o.textColor)||on(c);btn.style.bottom=(20+lift)+'px';
if(style==='launcher'){btn.innerHTML=${JSON.stringify(LAUNCHER_ICON)};btn.setAttribute('aria-label',label);btn.setAttribute('aria-haspopup','dialog');btn.setAttribute('aria-expanded','false')}
else btn.textContent=label;
btn.onclick=function(){
if(style!=='launcher'){dialog(link(o),o,'popup',btn);return}
if(open&&cur===open){open.close();return}
open=dialog(link(o,'view=panel'),o,'panel',btn,side,lift,function(){btn.setAttribute('aria-expanded','false');open=null});
if(open){btn.setAttribute('aria-expanded','true');btn.setAttribute('aria-controls',open.id)}};
d.body.appendChild(btn)}
function init(o,s){
var st=o.style||'inline',t,f,u;
if(st==='launcher'||st==='badge'){ready(function(){corner(o,st)});return}
var at=o.parentElement||null;if(!at&&!(s&&s.parentNode))return;
function put(e){at?at.appendChild(e):s.parentNode.insertBefore(e,s)}
if(st==='button'||st==='text'){
u=o.url&&String(o.url).indexOf(B+'/')===0?o.url:'';
t=el(st==='text'?'a':'button',st==='text'?'dbd-t':'dbd-b');t.textContent=o.text||BM;
if(st==='text'){t.href=u||'#'}else{t.type='button';var c=hex(o.color)||'#0e7c4c';t.style.background=c;t.style.color=hex(o.textColor)||on(c)}
t.onclick=function(e){e.preventDefault();dialog(link(o),o,'popup',t)};put(t);return}
u=link(o);if(!u)return;f=frame(u,o);f.loading='eager';
f.style.cssText='border:0;width:100%;display:block;min-height:'+(parseInt(o.height,10)||700)+'px;color-scheme:normal';
live.push({f:f,u:u,r:1});put(f)}
d.addEventListener('click',function(e){
var t=e.target&&e.target.closest&&e.target.closest('[data-daybound-open]');var u=t&&link(t.dataset);if(!u)return;e.preventDefault();dialog(u,t.dataset,'popup',t)});
return{v:1,init:init,
open:function(o){return dialog(link(o||{}),o||{},'popup',d.activeElement)},
close:function(){if(cur)cur.close()}}}})(window,document)`.replace(/\n/g, '')
}

/**
 * `GET /embed.js`.
 *
 * Cached for an hour rather than immutably: the URL is unversioned by design —
 * a customer pastes one snippet and never touches it again — so the cache
 * lifetime is also the upper bound on how long a fix takes to reach them.
 */
export function buildEmbedRoutes(ports: EnginePorts): Hono<{ Bindings: Record<string, unknown> }> {
  const app = new Hono<{ Bindings: Record<string, unknown> }>()

  app.get('/embed.js', (c) =>
    c.body(embedScript(ports.config.baseUrl), 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'public, max-age=3600',
      // Loaded cross-origin by <script src>, which needs no CORS header — but
      // a build tool fetching it does, and allowing that costs nothing.
      'access-control-allow-origin': '*',
    }),
  )

  return app
}
