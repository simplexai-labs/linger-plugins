# Telegram for Linger

Chat with Linger in Telegram. You create your own bot with Telegram's @BotFather, paste its token into Linger, scan one QR code and tap Start.

The plugin uses only Telegram's official [Bot API](https://core.telegram.org/bots/api). It never signs in to your personal account.

## Before you start

- **A Telegram account** on your phone or computer.
- **A bot that nothing else uses.** Create a new one for Linger, because Telegram passes each message to only one program.
- **Node.js** 22 or later. Behind a proxy, use 24.14 or later in version 24, or 25.4 or later.
- **macOS or Linux.** Telegram works while this Computer is on and Linger is running.

## Set up

1. In Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot` and choose a name and a username. BotFather answers with a token such as `123456789:AAE…`.
2. In Linger, open **Settings → Plugins** and add Telegram. Allow unverified plugins if Linger asks, and turn the plugin on.
3. Open **Settings → Channels** and turn on Telegram. Paste the token.
4. Scan the QR code with your phone, or open the link on this computer. Tap **Start** in Telegram. The bot greets you in the language of Linger. Continue in that chat.

The token is like a password. Anyone who has it controls the bot, so paste it only into Linger.

## What works

| | You → Linger | Linger → you |
| --- | --- | --- |
| Text | Yes | Yes, as plain text. Long replies arrive in parts. |
| Images and files | Up to 1 MB. Of an image, Linger gets the largest size that fits. | Up to 50 MB |
| Voice messages | Up to 1 MB. Linger turns them into text. | Sent as files |
| Videos | Up to 1 MB, as files | Sent as files |
| Stickers, locations and contacts | As text, such as the sticker's emoji | No |
| Polls, stories and messages with headings or tables | Linger is told what is missing. | No |
| Reactions, edits and deletions | Ignored | No |

- Telegram shows that Linger is typing until it answers, for at most five minutes.
- Images, files and voice messages need a Linger version that passes them on. With an older one, Linger only learns what is missing. An older version also sends files only up to 512 KB. For larger ones, you get a note to open Linger.
- To get the words of a voice message, set up speech recognition in Linger. Without it, Linger gets only the recording.
- If this Computer was off, Linger answers waiting messages when it is back. Telegram keeps them for 24 hours.
- Each image of an album is a message of its own. If you reply to one message, Linger does not see which one.
- Links in replies have no preview, because Telegram would open them without asking you.

## Permissions and data

- **Only the account that tapped Start can talk to Linger.** The link has a random code that works once. The bot ignores everyone else and all groups.
- Chats with bots are not end-to-end encrypted. Telegram can read them, as it can read all chats except secret chats.
- The plugin saves the token, the connected account and the language of its greeting in a file on this Computer that only your user account can read. Linger deletes it when you disconnect. The plugin does not store messages.
- Your messages and files go to your Linger server and to the model that Linger uses. Voice messages also go to the speech recognition you set up in Linger.
- The plugin connects only to `api.telegram.org`.

## If something goes wrong

- **Linger says that Telegram does not accept the token.** Open your bot in @BotFather, copy the token again and paste it in the same window. If the channel was connected before, select **Reconnect** in **Settings → Channels** first.
- **Linger says that another program uses the bot.** Create a new bot. A bot with a webhook or in another assistant cannot work for Linger at the same time.
- **This Computer cannot reach Telegram.** Some networks and countries block it. Linger passes on the `HTTPS_PROXY` of this Computer, but not one with a password.
- **Nothing happens after Start.** Scan the code that Linger shows now. Each time you open the window, it has a new one.
- **You want to use another Telegram account or another bot.** Select **Reconnect** in **Settings → Channels** and paste the token of the bot. @BotFather shows it under `/mybots`.
- **The channel stopped after an update from version 1.0.0.** That version kept the token in the plugin's settings, which a new version does not get. Select **Reconnect** once.
- **The channel shows an error.** Linger reconnects by itself after an outage. If the error stays, the token was replaced or another program uses the bot.

## Remove

Disconnect Telegram in **Settings → Channels** and uninstall the plugin in **Settings → Plugins**. Then send `/deletebot` to @BotFather, or `/revoke` to replace the token and keep the bot.

## About this package

- `bin/telegram.mjs` is the plugin, and `bin/channel.mjs` connects it to Linger. Neither uses a library.
- The setup link and the rules for sending again follow the Telegram channel of [OpenClaw](https://github.com/openclaw/openclaw/tree/main/extensions/telegram). No code was copied.
- To run the tests, use `node --test plugins/channel/telegram/tests/*.test.mjs`. They need no account.
- `icon.svg` is Telegram's logo from [telegram.org](https://telegram.org/img/website_icon.svg). Only its XML header is removed, because Linger does not accept one. Telegram's [logo page](https://telegram.org/tour/screenshots) offers its logos for uses such as "forward to Telegram" buttons, if people understand that you do not represent Telegram.

Linger maintains this plugin. It is not affiliated with or endorsed by Telegram. The name and the logo only identify the service.
