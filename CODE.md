# Watch Together — Code ki poori detail

Ye file batati hai ke app kya hai, code kesay kaam karta hai, har file me kya hai,
sync/encryption/chat/player/keyboard/landscape kesay chalte hain, aur is redesign
(Sections 2–9) me kya kya change hua. Aakhir me testing checklist hai — jo cheez
real phone par test nahi hui, wo saaf likhi hai.

Live app: https://shahranpro.github.io/watch-together/
Repo: shahranpro/watch-together (GitHub Pages, free hosting)

---

## 1. App kya hai

Do log ek hi link kholte hain, ek YouTube video (ya koi website link) paste karte
hain, video dono ke phone par ek sath sync me chalti hai (play/pause/seek dono
taraf se), aur neeche/side me chat hoti hai. Koi account nahi, koi apna server
nahi, koi kharcha nahi. Link ke aakhir me `#roomcode` hota hai — jis ke paas
link hai, wahi room me aa sakta hai.

Stack: plain HTML + CSS + vanilla JavaScript, PWA (Add to Home Screen se app
ban jati hai), MQTT over WebSocket (chat/sync messages), AES-GCM encryption.
Koi framework nahi, koi build step nahi — files seedha browser me chalti hain,
is liye 2GB RAM wale phone (Oppo A3s jaisay) par bhi halki chalti hai.

## 2. Files — har file ka kaam

| File | Kaam |
|---|---|
| `index.html` | Page ka dhacha: header, side menu (drawer), video player area, title row, bottom sheet (tabs, chat, Recently Watched, GIF picker, message box) |
| `css/app.css` | Saara design: colors, portrait layout, keyboard-open mini card, landscape (`body.land`), chat rows, recent cards |
| `js/app.js` | Saara behaviour: room, encryption, MQTT, player, sync, chat, Recently Watched, GIF, keyboard handler, landscape detect |
| `sw.js` | Service worker: app shell cache (offline khulna, tez load). Cache naam ab `wt-v2` |
| `manifest.webmanifest` | PWA manifest: naam, icon, standalone display (Add to Home Screen) |
| `icon.svg` | App icon (purple play button) |
| `README.md` | Project ki mukhtasir detail |
| `CODE.md` | Ye file — code ki poori detail |

`index.html` me CSS/JS `?v=5` ke sath load hote hain taake purani cached file
na chale jab naya version aaye.

## 3. Room system

- Link ka hash hissa (`#...`) hi room code hai. Agar link me code na ho to
  `crypto.getRandomValues` se 16 characters ka naya random code banta hai aur
  URL me lag jata hai. Purane chhote codes (masalan `#cgp1kd`) ab bhi chalte hain.
- Room code side menu me poora aur chat header me pill me chhota (`#cgp1kd`)
  dikhta hai.
- Share button link copy karta hai; wahi link doosre ko bhejna hai.

## 4. Encryption (privacy)

Chat aur sync messages public MQTT broker se guzarte hain, lekin **encrypted**
hote hain, taake broker ya koi aur parh na sake:

- Room code se SHA-256 ke zariye do alag cheezein banti hain:
  `wt-key:<code>` se AES-GCM ki encryption key, aur `wt-topic:<code>` se MQTT
  topic ka naam. Asli room code kabhi server ko nahi jata.
- Har message JSON ban kar AES-GCM se encrypt hota hai (har dafa naya random
  12-byte IV), phir base64 me `iv.ciphertext` ki shakal me publish hota hai.
- Doosri taraf wahi key se decrypt hota hai. Galat room wala message decrypt
  hi nahi ho sakta, chup chaap ignore ho jata hai.

Matlab: link jis ke paas hai, sirf wahi chat parh sakta hai. Link kisi aur ko
mat do.

## 5. MQTT aur message types

Broker: `wss://broker.emqx.io:8084/mqtt` (free public broker, WebSocket).
Har message me `from` (naam) aur `cid` (is device ki pehchan) hota hai; apne
hi messages wapas aayein to ignore ho jate hain.

| Type | Matlab |
|---|---|
| `join` | Main room me aaya (sirf pehli dafa) |
| `here` | Jawab: main pehle se online hoon |
| `chat` | Chat message (`id`, `text`, `gif`, `ts`) |
| `ack` | Message mil gaya (resend rokne ke liye) |
| `typing` | Doosra likh raha hai |
| `video` | Nayi YouTube video lagao (`id`, `time`, `playing`) |
| `site` | Website link lagao |
| `state-req` | Jo chal raha hai us ki halat bhejo (join/app-switch par) |
| `state` | Jawab: ye video, is time par, play/pause |
| `sync` | Leader har 5 second me apna time bhejta hai |
| `play` / `pause` | Play/pause is time par |
| `ping` | Har 15 second me "main online hoon" |

Partner 40 second tak koi message na bheje to "offline ho gaya" ki line chat
me aa jati hai. Connection ki halat header ke right side chhote dot se pata
chalti hai: hara = connected, laal = offline/reconnecting.

## 6. Video player aur sync

- YouTube ki official IFrame API use hoti hai. Ek hi player instance banta hai;
  nayi video `loadVideoById` (play) ya `cueVideoById` (pause halat me join) se
  lagti hai. Player/iframe kabhi DOM me move ya dobara create nahi hota —
  layout changes sirf CSS/class se hote hain, warna video reload ho jati.
- YouTube ke apne controls band hain (`controls:0`); upar hamare controls hain:
  beech me ↺10 / play-pause / 10↻, neeche heart, time row (HH:MM:SS), aur
  purple progress bar. Progress bar tap aur drag dono se seek hoti hai; seek
  ka message sirf chhorne (release) par ek dafa jata hai.
- Video par tap = controls show/hide. 3 second baad khud chhup jate hain,
  lekin pause halat me ya seek drag karte waqt nahi chhupte. Chhupe hon to
  sirf ☰ menu button rehta hai (landscape me side icons bhi).
- Video ka naam title row me aata hai (`yt.getVideoData().title`), neeche
  source (YouTube ya website ka domain), right side fullscreen button.
  Duration na ho to time row me `—` aur `LIVE` dikhta hai.
- Autoplay block ho jaye (browser ki policy) to "Tap to play" button aata hai.
  Buffering/error par chhota overlay message aata hai.
- Website link (YouTube ke ilawa) iframe me khulta hai; kuch sites (Netflix
  waghera) embed allow nahi kartin, wo nahi chalengi.
- Fullscreen poore wrapper (video+chat) par lagta hai aur screen ko landscape
  rotate karne ki koshish hoti hai. iPhone Safari par asli fullscreen nahi
  hota, wahan CSS fake-fullscreen chalta hai.

### Sync ka tareeqa

- Jo aakhri action kare (play/pause/seek/nayi video), wahi "leader" banta hai.
  Sirf leader har 5 second me `sync` bhejta hai.
- Doosri taraf farq (drift) 2 second se zyada ho tabhi seek hota hai, warna
  video ko chhera nahi jata (jhatke nahi aate).
- Remote command par `suppressUntilState` lag jata hai: jab tak player us
  halat tak na pohanchay, apne state-change events wapas publish nahi hote —
  is se echo/loop nahi banta.
- Pause halat me join karne wala `cueVideoById` se sahi time par rukta hai,
  khud play nahi hota. Pause me seek bhi sync hoti hai.
- App switch karke wapas aane par `state-req` jaata hai aur halat dobara
  mil jati hai.

## 7. Chat

- Messages bubbles me nahi, reference style rows me hain: left par 46px gol
  avatar (naam ka pehla harf), pehli line me naam + time + ⋯ menu, doosri
  line me message. Apna message "You" naam ke sath halki purple background par.
- ⋯ menu: **Copy** aur **Delete for me** (sirf apni taraf se delete hota hai).
- History phone par hi save hoti hai (`localStorage`, key `wtchat:<room>`,
  aakhri 200 messages) — refresh ke baad bhi chat rehti hai.
- Har message ki unique ID hoti hai. Doosra `ack` bhejta hai; ack na aaye to
  message har 8 second me dobara bheja jata hai, aur ID ki wajah se duplicate
  nahi banta. Net band ho kar khule to bhi pending messages chale jate hain.
- Naya message aaye aur tum neeche ke qareeb (120px ke andar) ho to chat khud
  neeche scroll hoti hai; upar parh rahe ho to "↓ Naya message" chip aata hai.
  Apna message hamesha neeche le jata hai.
- Typing indicator ki jagah pehle se reserved hai, layout upar-neeche nahi hota.
- Message box: gol pill textarea (16px font, taake iPhone zoom na kare),
  left par GIF button, right par 49px purple gol send button. Send/GIF dabane
  par keyboard band nahi hota (`preventDefault` on pointerdown).
- Landscape me chat band ho aur message aaye to chat icon par unread badge
  banta hai.

### GIF

GIF button aur picker bana hua hai (KLIPY API ke hisaab se — Tenor API band ho
chuki hai), lekin `GIF_KEY` abhi khaali hai, is liye button dabane par toast
aata hai "GIF key abhi nahi lagi". Key lagani ho to klipy.com se free API key
le kar `js/app.js` me `const GIF_KEY = ''` me daal do; phir picker sheet ke
andar khulega, search + grid ke sath, aur GIF chat me image ki tarah jayega
(message me `gif` field; history aur resend me bhi shamil hai). Sirf https
GIF URLs load hoti hain.

## 8. Recently Watched

- Bottom sheet me do tabs hain: **Chat** aur **Recently Watched**. (Video chat,
  Members, Playlist jaan boojh kar nahi hain.)
- Jo video lage (tum lagao ya partner), wo list me save ho jati hai
  (`localStorage`, key `wtrecent:<room>`, zyada se zyada 50; favourite kabhi
  trim nahi hotay). Wahi video dobara lage to duplicate nahi banta, upar aa
  jata hai.
- Har card: left thumbnail (YouTube ki `mqdefault.jpg`) purple progress line
  ke sath, right naam (2 lines tak), source + kitni dair pehle, aur
  position/duration. Sath heart (favourite) aur ✕ (remove).
- Position har 5 second me update hoti hai. Card par tap karne se video wahi
  se resume hoti hai aur partner ko bhi sync ho jati hai.
- Order: favourites pehle, phir nayi se purani. "Clear all" button hai jo
  pehle confirm maangta hai (dobara dabana parta hai); favourites bach jate hain.
- Khaali ho to "Abhi koi video nahi dekhi" likha aata hai.
- Player par heart dabane se current video favourite ho jati hai (bhara hua
  purple heart).

## 9. Keyboard — glitch fix (sab se important hissa)

Purana code me do keyboard handlers thay aur ek (`fitVV`) aise element (`#app`)
ko dhoondta tha jo hai hi nahi — wo har dafa error deta tha, is liye iPhone par
chat box keyboard ke peeche chhup jata tha aur page jump karta tha. Ab **ek hi
handler** hai: `fitKeyboard()`.

- `visualViewport` ke resize/scroll, orientation change, aur message box ke
  focus/blur par chalta hai; `requestAnimationFrame` se throttle hota hai.
- Poori screen ki height (`fullH`) sirf tab yaad rakhi jati hai jab koi input
  focused na ho; rotate par reset ho jati hai.
  Keyboard ki height = `fullH - visualViewport.height`.
- `#shell` ko `translateY(visualViewport.offsetTop)` milta hai aur
  `window.scrollTo(0,0)` hota hai — page jump nahi karta.
- **Portrait:** shell ki height visual viewport jitni ho jati hai, chat box
  keyboard ke bilkul upar rehta hai. Video ek chhota card ban jata hai
  (176×99, chhote phone par 128×72) left side par, sath naam/source/time —
  video chalti rehti hai, reload nahi hoti. Ye sirf **tumhare** phone par hota
  hai; guest ki video waisi hi chalti hai.
- **Landscape:** shell ki height poori rehti hai, video bilkul nahi hilti;
  sirf chat panel ka neeche wala hissa keyboard ke upar ruk jata hai, aur
  typing ke doran tab bar/panel header chhup jate hain taake messages dikhein.
- Video/mini card par tap ya khaali chat area par tap = keyboard band.
  Messages scroll karne se band nahi hota.
- Side menu ke inputs me likhne se chat wala keyboard layout trigger nahi hota.

## 10. Landscape aur rotation

- `screen.orientation.type` se pata chalta hai ke phone landscape hai ya nahi
  (chhoti side 600px se kam ho to phone mana jata hai); body par `land` class
  lagti hai. CSS orientation media queries par bharosa nahi kiya gaya, kyunke
  keyboard khulne par kuch browsers unhe galat trigger kar dete hain.
- Landscape me video poori screen, chat us ke **upar** right side par
  translucent blur panel ki shakal me (width `clamp(280px,42vw,380px)`),
  300ms slide animation ke sath. Right kinare par patli rail hai: upar chat
  toggle icon (panel khula ho to right hissa bhara hua, band ho to khaali,
  unread badge ke sath), neeche fullscreen icon.
- Controls (heart/time/progress) neeche-left rehte hain; panel khula ho to
  wo sirf khaali jagah use karte hain. Auto-hide hota hai, lekin chat panel
  nahi chhupta.
- Rotate karne par video chalti rehti hai (reload nahi), likha hua draft,
  chat scroll, active tab aur panel ki halat sab barqarar rehte hain.
- Notch/Dynamic Island ke safe-area dono taraf respect hote hain.
- Desktop (bari screen) par purana side-by-side layout hai: video left, chat
  right 380px.

## 11. Side menu (drawer) — jo nahi chhera gaya

☰ button se khulne wala menu bilkul pehle jaisa hai: wahi design, wahi
contents aur order (Room ID, Your name, Video link, Play, Share link), wahi
width aur slide animation, wahi IDs. Sirf ☰ button saaf white icon ban gaya
hai. Naam `localStorage` me `wtname` key se save hota hai.

## 12. Is redesign me kya change hua (section by section)

- **Section 2 (na chhero):** side menu, sync engine, crypto, MQTT message
  types, localStorage keys (`wtname`, `wtchat:<room>`) — sab waisay ke waisay.
  Saare purane element IDs barqarar hain (check kiya gaya: koi ID missing nahi).
- **Section 3 (colors):** naya palette — page kala `#000`, sheet `#0e0f11`,
  tab/input `#1d1e20`, active tab `#342b4b`, accent `#8b5cf6`, muted
  `#8e8e93`. Icons inline SVG, thin white line style. Touch target kam se kam 44px.
- **Section 4 (portrait):** header video ke upar (☰ left, "Watch Together"
  center, connection dot right), video area `clamp(200px,31dvh,300px)`,
  title row (naam/source/fullscreen), bottom sheet gol corners ke sath:
  drag handle, Chat + Recently Watched tabs, panel header (room pill + share).
- **Section 5 (player):** heart, HH:MM:SS time row, drag wali progress bar
  (seek sirf release par publish), center controls, tap-toggle + 3s auto-hide,
  pause/drag par controls rehte hain. Purani neeche wali buttons row hata di
  gayi (us ke IDs JS compatibility ke liye hidden rakhe hain).
- **Section 6 (chat):** bubble-free rows, 46px avatar, "You", ⋯ menu
  (Copy/Delete for me), GIF button + picker (key khaali = toast), smooth
  scroll + "Naya message" chip, typing ki reserved jagah.
- **Section 7 (Recently Watched):** poora naya — save/resume/favourite/remove/
  clear-all, jaisa upar section 8 me likha hai.
- **Section 8 (keyboard):** toota hua `fitVV` aur purana `fitViewport` delete;
  ek hi `fitKeyboard()` handler; portrait mini card; landscape panel keyboard
  ke upar; send/GIF par keyboard band nahi hota.
- **Section 9 (landscape):** `body.land` detection, chat overlay panel, right
  rail (chat toggle + fullscreen), controls khaali jagah me, safe-areas.
- **Version:** CSS/JS `?v=5`, service worker cache `wt-v2`.

## 13. Testing checklist — sach wali report

Code level par jo check hua:

- ✅ `node --check js/app.js` — syntax theek hai.
- ✅ Saare purane element IDs mojood hain (script se compare kiya).
- ✅ Side menu ka HTML purane se bilkul identical hai (script se compare kiya).
- ✅ Sync/crypto/MQTT ke nishan (`wt-key:`, broker, `suppressUntilState`,
  message types) pehle jitne hi hain — engine nahi chhera gaya.
- ✅ Video chat / Members / Playlist kahin nahi hain.
- ✅ `?v=5` aur `wt-v2` lag gaye.

Real device par **test nahi hua** (ye Shahran ko khud test karna hai):

- ⏳ iPhone par keyboard 10 dafa kholna/band karna — jump/gap nahi hona chahiye.
- ⏳ Landscape me keyboard — video nahi hilni chahiye.
- ⏳ 5 messages jaldi jaldi bhejna — keyboard khula rehna chahiye.
- ⏳ Typing aur playing ke doran rotate karna.
- ⏳ Do phones par play/pause/seek/naya link sync.
- ⏳ Recently Watched se resume sahi time par.
- ⏳ Chhote sizes (320 wide, iPhone SE, Android 360×800) aur Add to Home
  Screen mode.
- ⏳ GIF — key lagne ke baad hi test hoga.

## 14. Aage kabhi chahiye ho to

- GIF key lagana (upar section 7 dekho).
- Apni movie file (mp4) chalana: HTML ka `<video>` tag lag sakta hai; YouTube
  ke liye iframe hi rahega, YouTube apni file nahi deta.
- Proper bari app (React/Next.js + apna Node server) tab sochna jab users
  bohat zyada hon ya Play Store par dalna ho; abhi ke use ke liye yehi halki
  web app sahi hai.

## 15. Fix round (28 Dec 2026) — 6 fixes

Source: `watch-together-fix-prompt.json`. `?v=5` → `?v=6`.

1. **Keyboard / `body.writing`:** Purana `kb-open` mini-card system hata diya.
   Touch device par `#msg` focus hote hi `body.writing` lagta hai. `#shell`
   ki height dono orientations me `visualViewport.height` aur
   `translateY(visualViewport.offsetTop)` hoti hai, taake input bar hamesha
   keyboard ke bilkul upar rahe. Writing ke doran header, tabs, panel header,
   drag handle, title row, mini info aur player controls hide ho jate hain.
   Portrait me video chalta rehta hai, height
   `min(150px, 32% of visible height)` (`--vvh` CSS variable se). Message
   list `flex:1; min-height:0` hai. Focus, blur aur rotation ke baad
   0/120/350/600 ms par dobara calculate hota hai (iOS size dair se batata hai).
2. **Send par keyboard wapas nahi khulta:** `sendChat()` aur `sendGif()` ab
   kabhi `msgEl.focus()` nahi karte. Send button par `touchend` aur
   `mousedown` par `preventDefault()` hai aur message `touchend` se bhejta
   hai — keyboard khula hai to khula rehta hai, band hai to band rehta hai.
3. **Landscape chat band bhi hota hai:** `#chatFab` ab `body.chat-closed`
   dono taraf toggle karta hai aur header se upar (z-index 45) rehta hai.
   Band karne par `#msg` blur hota hai; kholne par unread badge clear aur
   last message par scroll. Panel width `clamp(260px,40vw,360px)`; header,
   controls, seek bar aur title row panel ke neeche nahi jate (right offset).
4. **WhatsApp bubbles:** Meri messages right par purple bubble, guest ki left
   par dark grey bubble naam ke sath. Avatar nahi, bubble max-width 80%.
   Time bubble ke andar bottom-right; meri message par ✓ (sent) aur ack aane
   par ✓✓ (delivered) — ack par DOM me tick update hota hai. ⋯ menu
   (Copy / Delete for me) waisa hi hai.
5. **Shared Recently Watched:** List ab dono ko dikhti hai. `{t:'recent',
   items, removed}` AES-GCM encrypted hokar `topic + '/recent'` par
   `retain:true, qos:1` se jata hai; connect par usi topic ko subscribe
   karte hain, is liye baad me join karne wale ko bhi list mil jati hai.
   Merge item `key` se hota hai, naya `upd` timestamp jeet-ta hai. Delete /
   Clear all par tombstone (`removed`, localStorage `wtrecent:<room>:removed`)
   banta hai taake deleted item wapas na aaye. Publish sirf asal change par
   hota hai (signature check; title/position ke farq par publish nahi, is
   liye endless loop nahi banta). `recent` messages presence
   (online/offline) logic se pehle handle hote hain.
6. **`[hidden]` fix:** `[hidden]{display:none!important}` — "Clear all" ab
   Chat tab par nahi dikhta.

**Test:** `node --check js/app.js` OK. Real iPhone par test nahi hua —
keyboard dono orientations me, send khule/band keyboard ke sath, landscape
chat 5 dafa kholna/band karna, aur do phones par bubbles + shared Recently
Watched Shahran ko khud check karna hai.

## 16. Layout fix — chat kabhi video ko cover nahi karti (28 Dec 2026)

Prompt: `watch-together-layout-prompt.json`. Sirf CSS + `?v=6` → `?v=7`; JS, IDs, side menu, sync, encryption, WhatsApp chat nahi chhere. Iframe move/reload nahi hota, sirf body classes (`writing`, `land`, `chat-closed`) layout badalti hain.

### Portrait, keyboard khula (`body.writing`)
- Video top par poori width, 16:9: height `min(56.25vw, visible height - 128px - safe-area top)` (`--vvh` visualViewport se aata hai). Poori video nazar aati hai, chat us ke upar nahi aati.
- Messages + message box upar tabs (Chat / Recently Watched) wali jagah par aa jate hain.
- Hide: header, tabs, panel header, drag handle, title row, player controls, center controls, seek bar.
- Compact: chhoti bubble padding, time text ke sath ek line me (float), ⋯ button hide, message box/GIF/send 40px.
- Keyboard band = normal layout tabs ke sath wapas.

### Landscape (`body.land`) — side by side
- Purana overlay/blur/offset khatam. Video left (flex:1), chat right normal flex column, width `clamp(250px,34vw,330px)`, solid dark background, absolute nahi.
- Chat band (`chat-closed`) = panel `display:none`, video poori width.
- Toggle button video area ke top-right corner par (panel khula ho to panel se pehle, band ho to screen ke right par).
- Fullscreen video ke bottom-right, seek bar ke upar. Video title block hide hai taake heart se na takraye; heart/time/seek/center buttons video area ke andar hi rehte hain.
- Header sirf video area ke upar; title/green dot toggle aur panel se door (right offset).
- Panel: tabs 40px, text ek line, icons nahi; panel header hide (messages ko zyada jagah); list scroll, message box neeche; safe-area right/bottom respect.
- Typing: shell visualViewport jitna hota hai, is liye chat/message box keyboard ke upar rehte hain aur video left par uncovered rehti hai.

### Testing
Code level: `node --check` OK. Real iPhone par test nahi hua — Shahran ko check karna hai: portrait keyboard me poori video + typed text, chhota phone 375x667, landscape 812x375 overlap/chat toggle, rotate par video reload na ho, side menu pehle jaisa.

## 17. Controls auto-hide + title/Chat header remove (28 Dec 2026)

Shahran ke screenshots par 4 changes; baqi sab (side menu, sync, encryption,
WhatsApp chat, layout) nahi chhera. `?v=7` → `?v=8`.

1. **Auto-hide fix:** Pehle masla ye tha ke auto-hide timer sirf `showCtl()`
   call par chalta tha — video menu/remote se play ho to timer kabhi start
   hi nahi hota tha, controls video par rukay rehte thay. Ab
   `updatePlayerUI()` (har 500ms) dekhta hai: video playing hai, controls
   visible hain aur timer nahi chal raha, to `showCtl()` se 3 second ka
   timer lazmi start kar deta hai. 3 second baad sab overlay gayab:
   header (☰ menu, "Watch Together", green/red dot — `body.ctl-hidden`
   class se, kyunke header playerwrap ke bahar hai), center ±10/play,
   heart, times, seek bar aur fullscreen button. Video par tap = controls
   wapas + naya 3s timer; dobara tap = foran hide. Paused ho to controls
   hamesha visible rehte hain (`showCtl(true)`), seek drag ke doran bhi
   hide nahi hote.
2. **Video name row remove:** Video ke neeche title + "YouTube" source wali
   row (`#titlerow`) `display:none` kar di — chat ko zyada space mili.
   Element IDs (`vidtitle`, `vidsource`) JS ke liye DOM me rakhe hain.
   Fullscreen button (`#fsbtn`) title row se nikaal kar video ke
   bottom-right par laga diya, seek bar ke upar; controls ke sath
   auto-hide/show hota hai. Portrait aur landscape dono me.
3. **Chat header row remove:** "Chat" label, `#roomcode` pill aur share
   icon wali row (`#sidehead`) portrait me bhi `display:none` (landscape
   me pehle se hidden thi) — chat ko zyada space. Tabs (Chat / Recently
   Watched) waisay hi hain. IDs DOM me rakhe hain; room code aur share
   side menu (☰) me pehle se mojood hain. "Clear all" button sidehead se
   nikaal kar Recently Watched pane ke upar laga diya taake wo feature
   khatam na ho (sirf Recently tab par dikhta hai).
4. **Center pause/play icon:** Neela emoji ⏸️ hata diya. Ab plain white
   SVG icon hai (pause = do white bars, play = white triangle), ±10 aur
   baqi icons nahi chhere. JS `PAUSE_SVG`/`PLAY_SVG` se state ke hisaab
   se badalta hai, sirf state change par (har 500ms DOM nahi likhta).

**Test:** `node --check` OK, saare IDs mojood, ⏸ emoji kahin nahi.
Real iPhone par test nahi hua — Shahran ko check karna hai: video play
hone ke ~3 second baad controls gayab, tap par wapas, pause par visible,
fullscreen button video par, chat ko mili extra space.

## Update — 31 Dec 2026: Direct mp4/video link support (v=11, SW wt-v3)

Shahran ne option 2 choose kiya: YouTube ke sath direct video file link
bhi chale.

**Kya change hua:**
1. **Naya `<video id="fileplayer">`** `index.html` me `#player` ke baad,
   `hidden` default. CSS: absolute inset 0, `object-fit:contain`, black
   background. Sirf direct link par show hota hai; YouTube par iframe
   player waisa hi hai. Saare purane element IDs barqarar.
2. **Link pehchan (`isDirectVideo`):** URL pathname `.mp4/.webm/.mov/
   .m4v/.m3u8` par khatam ho to direct file. `.m3u8` Safari/iPhone par
   native chalta hai; baqi browsers ke liye hls.js CDN se lazy-load
   hota hai sirf zaroorat par. Movie-site ki page link (maslan
   multimovies wali) direct file nahi hoti — wo purani site-iframe
   wali raah par jayegi aur aam tor par nahi chalegi.
3. **Unified media helpers:** `hasMedia/curTime/curDur/curPlaying/
   curSeek/curPlay/curPause/pubPlayPause` — controls, seek bar, ±10s,
   center play/pause, time display, auto-hide timer aur 5s leader sync
   ab dono players (YouTube + file) par ek hi code se chalte hain.
   Fullscreen pehle se wrapper par tha, file par bhi kaam karta hai.
4. **Sync messages:** naya `{t:'file',u,time,playing}`; `play/pause/
   sync/state` me `file` field add (purane YouTube messages compatible,
   `id` null hota hai file mode me). Remote command echo suppression
   file ke liye `fileSuppress` flag se — apna play/pause publish nahi
   hota jab remote se aaya ho. Join/state-req par file bhi milti hai,
   position ke sath. Drift >2s par seek, leader-only sync barqarar.
5. **Autoplay block:** file play reject ho to wahi "Tap to play"
   button. Loading/Buffering overlay file events (`waiting/playing`)
   se; galat link par overlay: "Ye video link nahi chala — direct mp4
   link check karo".
6. **Recently Watched:** type `'file'`, key `file:<url>`, title file
   name se, meta me "Video file · host", position/duration 5s saver
   se, resume par wahi position + partner ko `{t:'file'}` publish.
   Shared recent (retained topic) me bhi jata hai.
7. **Version bump:** `?v=10` → `?v=11` (css+js), SW cache `wt-v2` →
   `wt-v3`. Menu placeholder: "YouTube ya mp4 video link paste karo".

**Test:** `node --check js/app.js` OK, CSS braces balanced (158/158).
Real phone par test bacha hai: dono phones par mp4 play/pause/seek
sync, tap-to-play jab autoplay block ho, m3u8 iPhone/Android par,
Recently Watched se mp4 resume, aur koi aisi mp4 link jo CORS/hotlink
block kare (server mana kare to video nahi chalegi — ye app ki ghalti
nahi hogi).
