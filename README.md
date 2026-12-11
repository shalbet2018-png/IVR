# SimuFlow IVR – setup guide

SimuFlow is a Windows app that lets a business build a phone menu ("Welcome to Kamau Hardware, for sales press 1…"), and then answers every call to their number automatically. Customers pay a monthly subscription with M-Pesa, and the money goes straight to **your** Paybill or Till.

There are two parts:

| Part | What it does | Where it runs |
|---|---|---|
| **Desktop app** (`SimuFlow-IVR-Setup-1.0.0.exe`) | Sign up, build the call flow, test calls, pay, see calls and voicemails | Your PC and your customers' PCs |
| **Server** (`server/` folder) | Answers the real phone calls, takes M-Pesa payments, keeps accounts | Online, 24/7 (e.g. Render.com) |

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
