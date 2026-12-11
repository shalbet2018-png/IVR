# SimuFlow IVR – setup guide

SimuFlow is a Windows app that lets a business build a phone menu ("Welcome to Kamau Hardware, for sales press 1…"), and then answers every call to their number automatically. Customers pay a monthly subscription with M-Pesa, and the money goes straight to **your** Paybill or Till.

There are two parts:

| Part | What it does | Where it runs |
|---|---|---|
| **Desktop app** (`SimuFlow-IVR-Setup-1.0.0.exe`) | Sign up, build the call flow, test calls, pay, see calls and voicemails | Your PC and your customers' PCs |
| **Server** (`server/` folder) | Answers the real phone calls, takes M-Pesa payments, keeps accounts | Online, 24/7 (Render.com for Africa's Talking only; a VPS for SIP) |

Phone calls and M-Pesa need a server that is always online, because Africa's Talking and Safaricom have to reach it even when the PC is switched off.

---

## 1. Try it now (no accounts needed)

1. Double-click **SimuFlow-IVR-Setup-1.0.0.exe** and click through the installer. If Windows shows "Windows protected your PC", click **More info → Run anyway** (the app is not code-signed yet).
2. Open **SimuFlow IVR** from the desktop. It starts in **TEST MODE**: a private server runs inside the app, and payments are simulated.
3. Create an account, add any number, open **Call flow**, set the Sales phone number, click **Save**.
4. Open **Test call**, press the green button and use the keypad. Tick "Read messages aloud" to hear it.
5. Open **Subscription → Pay**. In test mode the payment is approved after a few seconds.

## 2. Go live

### a) Get a voice number – Africa's Talking
1. Sign up at africastalking.com and switch to your live account.
2. Buy a voice number (Voice → Phone numbers → Request number). Kenyan numbers are available.
3. Top up the account; Africa's Talking charges per minute for calls.
4. After you deploy the server (step c), set each number's **Callback URL** to `https://YOUR-SERVER/voice/callback` (the app shows this under Settings).

You can buy numbers in your own account and give one to each customer (they type it on the Home page), or customers can point their own Africa's Talking numbers to the same callback URL.

### b) Get paid by M-Pesa – Safaricom Daraja
1. You need a **Paybill** or **Till (Buy Goods)** number registered to you.
2. Create an account at developer.safaricom.co.ke, create an app and note the **Consumer Key** and **Consumer Secret**.
3. Apply to "Go Live" for **M-Pesa Express (STK Push)** with your Paybill/Till. Safaricom emails you the **Passkey**.
4. Test first with the sandbox keys (`MPESA_ENV=sandbox`, shortcode `174379` and the sandbox passkey from the Daraja portal), then switch to `production`.

Every subscription payment triggers an STK prompt on the customer's phone; the money lands in your Paybill/Till like any other M-Pesa payment, with account reference `IVR…`.

### c) Put the server online – Render.com (simplest)
1. Put this folder in a GitHub repository.
2. On render.com: **New → Blueprint**, pick the repository. It reads `render.yaml`.
3. Fill in the settings it asks for (see `server/.env.example` for what each one means): `PUBLIC_URL` (your Render address, e.g. `https://simuflow-server.onrender.com`), and the four M-Pesa values.
4. Use at least the Starter plan, so the data disk is kept and the server never sleeps.

Any host that runs Node.js 18+ or Docker works too (a `Dockerfile` is included). Keep `DATA_DIR` on a disk that survives restarts.

### d) Point the app at your server
Either:
- each user opens **Settings → Online server address**, pastes your server address and clicks **Save and restart**, or
- (better for selling) put the address in `desktop/config.json` and rebuild the installer (step 4). Then every copy you hand out connects to your server automatically.

## SIP trunks (any phone provider)

Besides Africa's Talking, SimuFlow can answer calls that arrive on a **SIP trunk**. This works with Safaricom Business, Airtel Business, or any VoIP provider that gives you a phone number with SIP details. The same call flows work for both.

How it works: a free call server called **Asterisk** runs next to the SimuFlow server. It connects to your provider and hands every call to SimuFlow. Prompts are spoken by a built-in computer voice, or played from your own recordings.

SIP needs a **Linux server with its own public IP address (a VPS)**. Render.com cannot carry phone audio, so it can only do Africa's Talking.

### Going live with SIP, step by step
1. **Get a SIP trunk.** Ask your provider for a SIP trunk with a phone number (a "DID"). Tell them you will use **Asterisk** with **registration** (username and password) or **IP authentication**. They will send you: a SIP server address, a username, a password, a phone number, and possibly a port. If they use IP authentication, they will ask for your server's IP address (step 3 shows it).
2. **Rent a VPS.** Any provider is fine, for example DigitalOcean, Hetzner, Vultr or a Kenyan host. Choose **Ubuntu 24.04**, 1–2 GB RAM, about $6–12 a month. A server in or near Africa gives better call quality. Note its IP address.
3. **Point a domain at it.** In your domain's DNS settings, add an **A record**, for example `ivr.yourbusiness.co.ke`, pointing to the VPS IP address.
4. **Install SimuFlow on the VPS.** Log in to the VPS as root and run:
   `curl -fsSL https://raw.githubusercontent.com/shalbet2018-png/IVR/main/deploy/install.sh | bash`
   It asks for your domain, then installs everything: HTTPS, the server, Asterisk, and the firewall. At the end it prints your server address, owner dashboard link and server IP.
5. **Add your M-Pesa keys.** Edit `/opt/simuflow/deploy/.env`, fill in the `MPESA_` lines, then run `cd /opt/simuflow/deploy && docker compose up -d`.
6. **Connect the app.** In the app go to **Settings → Server**, paste `https://your-domain`, then click **Save and restart**. Create your account.
7. **Enter the SIP details.** Go to **Settings → Phone line → SIP trunk**. Fill in the server, username, password and port from step 1, then save. The status should change to **Connected**. With IP authentication, leave the password empty.
8. **Add your number.** On the **Home** page, enter the phone number from your provider, build your call flow, and call the number from any phone.

If the status shows "Provider refused the username or password", check the details with your provider. If calls connect but you hear nothing, make sure your VPS provider's firewall allows UDP 5060 and 10000–10200 (the installer opens these on the server itself).

To update later: `cd /opt/simuflow && git pull && cd deploy && docker compose up -d --build`.

## 3. Running the business
- **Owner dashboard:** open `https://YOUR-SERVER/admin?key=YOUR_ADMIN_KEY` to see customers, who has paid, and revenue for the last 30 days.
- **Price and free trial:** change `PRICE_KES` and `TRIAL_DAYS` on the server and restart.
- **When a subscription runs out,** callers hear "this service is temporarily unavailable" until the customer pays again. Paying early adds 30 days on top.

## 4. Rebuilding the installer (for developers)
On Windows: install Node.js 22+ and NSIS, then in `desktop/`: `npm install` and `npm run dist`.
On Linux: also `apt install nsis`. The installer is written to `desktop/dist/`.

Run `npm test` in `server/` to check the call engine, the voice callback and the M-Pesa callback.

## What a call flow can do
| Step | What happens |
|---|---|
| 🔢 Menu | Reads options and waits for a key press (1–9, 0, *). Invalid or no key: repeats up to twice. |
| 💬 Message | Reads a message, then goes to the next step. |
| 📲 Forward call | Connects the caller to any phone number (calls are recorded). |
| 🎙️ Voicemail | Records a message; it appears under "Calls & messages". |
| 👋 Goodbye | Says goodbye and hangs up. |

Each step can use the computer voice or a recorded MP3 (Advanced → audio file link).

## Downloads
Every push to `main` builds the Windows installer on GitHub and publishes it on the Releases page as `v<version>` (the version in `desktop/package.json`). To ship a new version, raise that number and push.
