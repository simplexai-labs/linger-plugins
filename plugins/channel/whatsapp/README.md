# WhatsApp for Linger

Give your Another Me its own WhatsApp number. Scan one QR code with the separate number, enter your own number, then chat with Another Me from your own WhatsApp, as you would with anyone else. There is no API key.

The plugin links this Computer to the separate account the way WhatsApp Web does, with the open-source library [Baileys](https://github.com/WhiskeySockets/Baileys).

> **Not an official WhatsApp integration.** WhatsApp's [terms do not allow unofficial apps](https://faq.whatsapp.com/1217634902127718), and it can restrict or ban accounts that use them. Use a number you can afford to lose, never your own.

## Before you start

- **A separate number for Another Me**, registered in WhatsApp or WhatsApp Business. WhatsApp can keep [two accounts on one phone](https://faq.whatsapp.com/1068436057886812). The number needs room for one more linked device. WhatsApp allows four.
- **Your own WhatsApp** on another number, to chat with Another Me.
- **Node.js** 22 or later. Behind a proxy, use 24.14 or later in version 24, or 25.4 or later.
- **macOS or Linux.** WhatsApp works while this Computer is on and Linger is running.

## Set up

1. In Linger, open **Settings → Plugins** and add WhatsApp. Turn on **Allow unverified local plugins** if it is off, then enable the plugin.
2. Open **Settings → Channels** and turn on WhatsApp. Linger shows a QR code. In the WhatsApp account **with the separate number**, open **Linked devices**, tap **Link a device** and scan the code.
3. Enter **your own** WhatsApp number with its country code, such as `+1 555 123 4567`.
4. Another Me sends you a message in WhatsApp. Continue in that chat.

## What works

| | You → Another Me | Another Me → you |
| --- | --- | --- |
| Text | Yes | Yes, long replies arrive in parts |
| Images and files | Up to 1 MB | Up to 50 MB |
| Voice messages | Up to 1 MB. Linger turns them into text. | Sent as files |
| Stickers and videos | Up to 1 MB, as files | Sent as files |
| Locations, contacts and polls | Another Me is told what is missing. | No |
| Reactions, edits and deletions | Ignored | No |

- WhatsApp shows that Another Me is typing until it answers, for at most five minutes.
- Images, files and voice messages need a Linger version that passes them on. With an older one, Another Me is told what is missing.
- An older Linger version sends files up to 512 KB. For larger ones, you get a note to open Linger.
- To get the words of a voice message, set up speech recognition in Linger. Without it, Another Me gets only the recording.
- If this Computer was off, Another Me answers waiting messages when it is back.
- While Linger is connected, the separate account shows as online, and its phone may not show notifications.

## Permissions and data

- **Only the number you entered can talk to Another Me.** It ignores everyone else who writes to the number, all groups, and messages sent from the number itself.
- A linked device can access the whole WhatsApp account of the separate number. The plugin does not download its chat history.
- The login is saved in Linger's data folder on this Computer. It is not encrypted there, so anyone who can read your files can use the separate account. Messages wait in the same folder until Linger has them.
- Your messages and files go to your Linger server and to the model that Another Me uses. Voice messages also go to the speech recognition you set up in Linger.
- The plugin connects only to WhatsApp's servers.

## If something goes wrong

- **No QR code appears.** Check that this Computer can open `web.whatsapp.com`.
- **Linger says that you entered the linked number.** Enter your own number instead. If you linked your own number by mistake, log out Linger under **Linked devices** on your phone and start again with the separate number.
- **You entered the wrong number.** Disconnect WhatsApp in **Settings → Channels** and set it up again.
- **WhatsApp asks for a passkey.** WhatsApp sometimes adds this step, and the plugin does not support it yet.
- **The channel shows an error.** Linger reconnects by itself after an outage. If the error stays, the link has ended, because the device was removed or the phone with the separate number was not used for 14 days. Select **Reconnect** in **Settings → Channels** and set it up again.

## Remove

Disconnect WhatsApp in **Settings → Channels**. This deletes the saved login and removes Linger from the account's **Linked devices**. If Linger is still listed there, because this Computer was offline or your Linger version is older, tap it and log it out. Then you can uninstall the plugin in **Settings → Plugins**. Uninstalling alone does not log it out.

## About this package

- `bin/whatsapp.mjs` is the plugin, and `bin/channel.mjs` connects it to Linger.
- `bin/baileys*` is Baileys 7.3.1 with its dependencies in one file, because Linger does not install packages for channels. Their licenses are in `bin/baileys-licenses.txt`. To rebuild the files, run `docs/baileys/build.sh`. The same lockfile gives the same files.
- To run the tests, use `node --test plugins/channel/whatsapp/tests/*.test.mjs`. They need no account.

Linger maintains this plugin. It is not affiliated with or endorsed by WhatsApp or Meta, and uses the name and icon only to identify the service. `icon.svg` is the [icon of whatsapp.com](https://static.whatsapp.net/rsrc.php/y1/r/FJbTMJqMap7.svg) with its color moved from a style rule to `fill`. WhatsApp names and logos belong to Meta.
