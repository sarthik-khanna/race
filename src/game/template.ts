export const GAME_TEMPLATE = `
  <canvas id="scene" aria-label="Race view"></canvas>

  <aside class="panel" data-view="pair">
    <div class="panel-top">
      <strong class="logo">Tilt GP</strong>
      <button class="ghost" id="to-phone" type="button">This is my phone</button>
    </div>
    <h1>Your phone is the wheel</h1>
    <p>Scan this with your phone camera, or open this address on the phone and type the number.</p>
    <div class="join-row">
      <canvas id="qr" width="320" height="320" role="img" aria-label="QR code with the pairing link"></canvas>
      <p class="code" id="code" aria-label="Room code">····</p>
    </div>
    <p class="warning" id="address-warning" hidden></p>
    <p class="notice" id="status" role="status"></p>
    <div class="panel-actions">
      <button class="ghost" id="new-code" type="button">Get a new code</button>
      <button class="ghost" id="play-keyboard" type="button" disabled>Play with the keyboard</button>
    </div>
  </aside>

  <aside class="panel" data-view="setup" hidden>
    <div class="panel-top"><strong class="logo">Tilt GP</strong></div>
    <h1 id="hint">Phone connected</h1>
    <p>The race starts when you calibrate.</p>
    <div class="rig">
      <div class="pedal brake"><i id="brake"></i><span>Brake</span></div>
      <svg class="wheel" id="wheel" viewBox="-110 -110 220 220" aria-hidden="true">
        <circle r="90" fill="none" stroke="#fff" stroke-width="24"/>
        <path d="M-90 0H90M0 0V90" stroke="#fff" stroke-width="20"/>
        <path d="M0 -102V-78" stroke="#ffd23f" stroke-width="16"/>
      </svg>
      <div class="pedal gas"><i id="gas"></i><span>Gas</span></div>
    </div>
    <details>
      <summary>Sensor details</summary>
      <dl>
        <div><dt>Steer</dt><dd id="v-steer">–</dd></div>
        <div><dt>Gas</dt><dd id="v-gas">–</dd></div>
        <div><dt>Brake</dt><dd id="v-brake">–</dd></div>
        <div><dt>Pitch</dt><dd id="v-pitch">–</dd></div>
        <div><dt>Roll</dt><dd id="v-roll">–</dd></div>
        <div><dt>Screen</dt><dd id="v-screen">–</dd></div>
        <div><dt>Packets / s</dt><dd id="v-rate">–</dd></div>
        <div><dt>Skipped</dt><dd id="v-dropped">–</dd></div>
        <div><dt>Round trip</dt><dd id="v-rtt">–</dd></div>
      </dl>
    </details>
  </aside>

  <section class="hud" data-view="race" hidden>
    <p class="chip place"><b id="position">6</b><span id="field">/6</span></p>
    <p class="chip lap">Lap <b id="lap">1</b><span id="laps">/3</span></p>
    <p class="chip clock"><b id="time">0:00.0</b></p>
    <p class="chip speed"><b id="speed">0</b><span>km/h</span></p>
    <p class="count" id="count" aria-live="assertive"></p>
    <p class="chip wrong" id="wrong-way" hidden>Wrong way. Turn around</p>
  </section>

  <section class="card" id="pause" role="status" hidden>
    <h2 id="pause-title"></h2>
    <p id="pause-text"></p>
  </section>

  <section class="card results" id="results" hidden>
    <h2 id="results-title"></h2>
    <table>
      <thead><tr><th scope="col">Place</th><th scope="col">Driver</th><th scope="col">Time</th></tr></thead>
      <tbody id="results-rows"></tbody>
    </table>
    <button class="primary" id="race-again" type="button">Race again</button>
  </section>

  <div class="corner">
    <button class="ghost" id="sound" type="button"></button>
    <button class="ghost" id="leave-keyboard" type="button" hidden>Use a phone instead</button>
  </div>
`;
