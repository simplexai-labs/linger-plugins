# WhatsApp for Linger

Scan a QR code with WhatsApp on your phone, then talk to your Another Me in the chat with yourself. There is no API key and no second phone number.

The plugin links this Computer to your account the way WhatsApp Web does, with the open-source library [Baileys](https://github.com/WhiskeySockets/Baileys).

> **Not an official WhatsApp integration.** WhatsApp's [terms do not allow unofficial apps](https://faq.whatsapp.com/1217634902127718), and it can restrict or ban accounts that use them. Do not link an account you cannot afford to lose.

## Before you start

- **WhatsApp** on your phone, with room for one more linked device. WhatsApp allows four.
- **Node.js** 22 or later. Behind a proxy, use 24.14 or later in version 24, or 25.4 or later.
- **macOS or Linux.** WhatsApp works while this Computer is on and Linger is running.

## Set up

1. In Linger, open **Settings → Plugins** and add WhatsApp. Turn on **Allow unverified local plugins** if it is off, then enable the plugin.
2. Open **Settings → Channels** and turn on WhatsApp. Linger shows a QR code and renews it when it expires.
3. In WhatsApp on your phone, open **Linked devices**, tap **Link a device** and scan the code. Linger appears in the list of linked devices.
4. In WhatsApp, start a new chat and choose yourself at the top of your contacts. Another Me answers there, and its replies start with **Another Me**.

## What works

| | You → Another Me | Another Me → you |
| --- | --- | --- |
| Text | Yes | Yes, long replies arrive in parts |
| Images and files | Only the caption. Another Me is told what is missing. | Up to 512 KB. For larger ones, you get a note to open Linger. |
| Voice messages, stickers and videos | Another Me is told what is missing. | Sent as files |
| Reactions, edits and deletions | Ignored | No |

- Replies are sent from your own account, so your phone may not notify you about them.
- There is no typing indicator.
- If this Computer was off, Another Me answers waiting messages when it is back.
- Do not link a second assistant that answers in the same chat, such as OpenClaw or Hermes. The two would answer each other.

## Permissions and data

- A linked device can access your whole WhatsApp account. This plugin uses only the chat with yourself. It skips every other chat and group before decrypting it, and it does not download your chat history.
- The login is saved in Linger's data folder on this Computer. It is not encrypted there, so anyone who can read your files can use your WhatsApp account.
- Your messages to yourself go to your Linger server and to the model that Another Me uses.
- The plugin connects only to WhatsApp's servers.

## If something goes wrong

- **No QR code appears.** Check that this Computer can open `web.whatsapp.com`.
- **WhatsApp asks for a passkey.** WhatsApp sometimes adds this step, and the plugin does not support it yet.
- **The channel shows an error.** Linger reconnects by itself after an outage. If the error stays, the link has ended, because you removed the device or did not use your phone for 14 days. Select **Reconnect** in **Settings → Channels** and scan a new code.

## Remove

Disconnect WhatsApp in **Settings → Channels**. This deletes the saved login. Then open **Linked devices** on your phone, tap Linger and log it out. You can uninstall the plugin in **Settings → Plugins**.

## About this package

- `bin/whatsapp.mjs` is the plugin, and `bin/channel.mjs` connects it to Linger.
- `bin/baileys*` is Baileys 7.3.1 with its dependencies in one file, because Linger does not install packages for channels. Their licenses are in `bin/baileys-licenses.txt`. To rebuild the files, run `docs/baileys/build.sh`. The same lockfile gives the same files.
- To run the tests, use `node --test plugins/channel/whatsapp/tests/*.test.mjs`. They need no account.

Linger maintains this plugin. It is not affiliated with or endorsed by WhatsApp or Meta, and the name only identifies the service. The package has no logo, because WhatsApp offers its logo files only to people who accept its [brand terms](https://www.meta.com/brand/resources/whatsapp/whatsapp-brand/).
