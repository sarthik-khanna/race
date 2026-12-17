export const CONTROLLER_TEMPLATE = `
  <form class="join" data-view="join">
    <strong class="logo">Tilt GP</strong>
    <label for="code">Enter the number on your laptop</label>
    <input id="code" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="0000" />
    <p class="message" id="join-message" role="status"></p>
    <button class="primary" type="submit">Connect</button>
    <button class="ghost" id="to-game" type="button">This is my laptop</button>
  </form>

  <section class="enable" data-view="enable" hidden>
    <h1>Connected to <span id="joined-code"></span></h1>
    <p>Turn the phone sideways, then turn on gyro steering. Tap Allow if it asks for motion access.</p>
    <button class="primary" id="enable" type="button">Enable Controls</button>
  </section>

  <section class="drive" data-view="drive" hidden>
    <div class="left">
      <div class="map">
        <canvas id="map" role="img" aria-label="Live track map"></canvas>
        <p class="big" id="d-count" aria-live="polite"></p>
      </div>
      <div class="pad">
        <button type="button" data-pad="left" aria-label="Steer left"><svg viewBox="0 0 24 24"><path d="M16 4 7 12l9 8z"/></svg></button>
        <button type="button" data-pad="right" aria-label="Steer right"><svg viewBox="0 0 24 24"><path d="m8 4 9 8-9 8z"/></svg></button>
      </div>
    </div>
    <div class="right">
      <div class="stats">
        <p class="stat speed"><b id="d-speed">0</b><span>km/h</span></p>
        <p class="stat"><span>Place</span><b id="d-place">–</b><span id="d-field"></span></p>
        <p class="stat"><span>Lap</span><b id="d-lap">–</b><span id="d-laps"></span></p>
      </div>
      <p class="message" id="drive-message" role="status"></p>
      <div class="actions">
        <button class="primary" id="calibrate" type="button">Calibrate</button>
        <button class="second" id="restart" type="button">Restart</button>
        <button class="mode" id="mode" type="button">Use buttons</button>
      </div>
      <div class="meter-row">
        <div class="meter"><i id="m-brake"></i><i id="m-gas"></i></div>
        <svg id="m-steer" viewBox="-60 -60 120 120" aria-hidden="true">
          <circle r="48" fill="none" stroke="#fff" stroke-width="13"/>
          <path d="M-48 0H48M0 0V48" stroke="#fff" stroke-width="11"/>
          <path d="M0 -58V-38" stroke="#ffd23f" stroke-width="13"/>
        </svg>
      </div>
      <div class="pad">
        <button type="button" data-pad="brake">Brake</button>
        <button type="button" data-pad="gas">Gas</button>
      </div>
    </div>
    <div class="rotate" role="alert">
      <svg viewBox="0 0 64 64" aria-hidden="true"><rect x="20" y="6" width="24" height="44" rx="4"/><path d="M10 40a24 24 0 0 0 20 18l-5-6m5 6-7 3"/></svg>
      <h2>Rotate your phone</h2>
      <p>If nothing changes, turn off portrait lock.</p>
    </div>
  </section>
`;
