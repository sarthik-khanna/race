# Tilt GP

A 3D racing game for the browser. The laptop shows the race and your phone is the steering wheel. Both open the same address.

Three laps against five computer drivers. Needs [Node.js](https://nodejs.org) 22.18 or newer.

## Play it on your own laptop

Phones only share tilt data over HTTPS, so a tunnel gives your laptop a temporary `https://` address. All commands are for PowerShell.

1. Go to the project folder, install and build. You need this once, and again after changing the code.

```powershell
cd C:\race
```

```powershell
npm install
```

```powershell
npm run build
```

2. Start the game and leave the window open.

```powershell
npm start
```

3. In a second PowerShell window, start the tunnel. The first run downloads Cloudflare's tunnel program.

```powershell
npx --yes cloudflared tunnel --url http://localhost:4400
```

4. Open the printed `https://….trycloudflare.com` address **on the laptop**. Do not use `localhost`, because the QR code would then point the phone at itself.
5. Turn off portrait lock on the phone and scan the QR code. On an iPhone, use Safari.
6. Tap **Enable Controls** and allow motion access.
7. Hold the phone like a steering wheel and tap **Calibrate**. The race counts down and starts.

Press `Ctrl + C` in both windows to stop. The tunnel address is new every time, and anyone who has it can open the page while it runs.

## Controls

| Phone | Keyboard | Does |
| --- | --- | --- |
| Tilt the top edge away | Up or W | Gas, more tilt is more gas |
| Tilt the top edge towards you | Down, S or Space | Brake, then reverse once stopped |
| Turn like a steering wheel | Left and Right, or A and D | Steer |
| Calibrate | | Makes the current angle neutral |
| Restart, then tap again | R | New race |
| | P or Esc | Pause |

The gyro is the main control. Tap **Use buttons** on the phone to drive with on-screen buttons instead. To try the game without a phone, choose **Play with the keyboard** on the laptop.

If the laptop is silent, click the page once. Browsers block sound until then.

## Put it online with Render

Render gives you a permanent HTTPS address, so you no longer need the tunnel. You need a GitHub account and a Render account.

1. Create an empty repository on GitHub, then run these in `C:\race`. Replace the address with your repository's.

```powershell
git init -b main
```

```powershell
git add .
```

```powershell
git commit -m "feat: tilt controlled racing game"
```

```powershell
git remote add origin https://github.com/YOUR-NAME/YOUR-REPO.git
```

```powershell
git push -u origin main
```

2. In the [Render dashboard](https://dashboard.render.com), choose **New**, then **Blueprint**, and pick the repository. `render.yaml` holds all the settings.
3. When the deploy finishes, open the `https://….onrender.com` address on the laptop and scan the QR code.

On the free plan the server sleeps when nobody uses it, so the first visit can take about a minute. The region is set to Singapore in `render.yaml`. Change it before the first deploy if you live elsewhere, because every steering movement travels through it. Run only one instance, because rooms live in the server's memory.

## If something goes wrong

| Problem | Fix |
| --- | --- |
| "Gyro is blocked" on an iPhone | Close the tab, scan the QR code again and tap Allow |
| "Rotate your phone" stays | Turn off portrait lock |
| The laptop thinks it is a phone, or the other way round | Use "This is my phone" or "This is my laptop" |
| The car pulls to one side | Hold the phone straight and tap Calibrate |
| The phone keeps disconnecting | Turn off Low Power Mode, because it can lock the screen mid-race. The server window shows who left and why |
| Port 4400 is in use | Run `$env:PORT = 4500; npm start` and use 4500 in the tunnel command |

## For developers

| Command | Does |
| --- | --- |
| `npm run dev` | Serves the source without a build. Refresh to see changes |
| `npm test` | Unit tests, including complete simulated races |
| `npm run test:e2e` | A full race in real Chrome with a simulated phone. Build first, takes about three minutes |
| `npm run typecheck` | TypeScript check |

- `server/` is the relay: rooms, pairing and limits. It never runs the game.
- `shared/` holds the messages and their validation.
- `src/sim/` is the track, physics, AI and race rules, with no graphics.
- `src/game/` is the laptop: 3D view, sound and race flow. The laptop decides everything.
- `src/controller/` is the phone: tilt, buttons and the live map.

Add `?stats` to the laptop's address and call `gameStats()` in the browser console to see the frame rate.

## Credits

Truck, tree and tent models and the sounds are by [Kenney](https://kenney.nl), from the [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing), CC0. The skid sound is by [Landeplage](https://github.com/Landeplage), CC0. The track, scenery and code are original.
