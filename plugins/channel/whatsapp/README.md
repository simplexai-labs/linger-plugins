# WhatsApp for Linger

Chat with your Another Me in WhatsApp. The plugin uses the official [WhatsApp Agent Platform](https://www.whatsapp.com/developer/WhatsApp-Agent-Platform-Developer-Manual.pdf). You create an agent in the WhatsApp app, and only you can chat with it. The plugin has no access to your other chats, contacts or groups.

## Before you start

- **WhatsApp with Agents.** In WhatsApp on your phone, look for **Settings → Agents**. WhatsApp is still rolling this out and [names no countries](https://faq.whatsapp.com/1050934623978152). Without that entry, this plugin cannot work yet.
- **Node.js** 22 or later. Behind a proxy, use 24.14 or later in version 24, or 25.4 or later.
- **macOS or Linux.** WhatsApp works while this Computer is on and Linger is running.

## Set up

1. In WhatsApp, open **Settings → Agents** and create an agent. Copy its API key. You can find the key again in the agent's chat, under **Chat info → API key**.
2. In Linger, open **Settings → Plugins** and add WhatsApp. Turn on **Allow unverified local plugins** if it is off.
3. Select **Set up**, paste the key, then select **Save & enable**.
4. Open **Settings → Channels** and turn on WhatsApp.
5. When Linger asks for it, send your agent a message in WhatsApp. Another Me answers in the same chat.

## What works

| | You → Another Me | Another Me → you |
| --- | --- | --- |
| Text | Yes | Yes, split after 4,096 characters |
| Images and files | Only the caption. Another Me is told what is missing. | Up to 512 KB. For larger ones, you get a note to open Linger. |
| Voice messages, stickers and videos | Another Me is told what is missing. | Sent as files |
| Reactions | Ignored | No |

- WhatsApp marks your message as read and shows that Another Me is typing. The indicator stops after about two minutes, even if the answer takes longer.
- WhatsApp allows 12 messages a minute from an agent. The plugin slows down a long series of messages to stay below that.
- WhatsApp keeps messages for 30 days. If this Computer was off, Another Me answers them when it is back.

## Permissions and data

- Chats with an agent are **not end-to-end encrypted**. WhatsApp says so in its [terms for third-party agents](https://www.whatsapp.com/legal/third-party-agents-terms). Meta processes these messages, and Linger receives them in readable form.
- The plugin sends requests only to `api.whatsapp.com`. It has no npm dependencies and writes no files.
- Your messages go to your Linger server and to the model that Another Me uses.
- Linger stores the API key encrypted on this Computer and passes it to the plugin as `WHATSAPP_AGENT_API_KEY`. Anyone with the key can read the agent's chat and write to you as the agent.

## If something goes wrong

- **Linger does not accept the API key.** A new key replaces the old one, and reinstalling WhatsApp also ends it. Create a new key in WhatsApp and save it in the plugin's settings.
- **The channel shows an error.** Linger reconnects every minute. Check that this Computer can reach `api.whatsapp.com`, and that no other program uses the same key. WhatsApp allows one listener for each agent, so create a separate agent for each program.
- **Another Me stopped answering after you changed your phone number.** WhatsApp gives you a new ID. Select **Reconnect** in **Settings → Channels**.

## Remove

Disconnect WhatsApp in **Settings → Channels**, then uninstall the plugin in **Settings → Plugins**. This deletes the saved API key. To end the key itself, remove the agent in WhatsApp under **Settings → Agents**.

## About this package

`bin/whatsapp.mjs` talks to WhatsApp, and `bin/channel.mjs` connects it to Linger. Run the tests with `node --test plugins/channel/whatsapp/tests/*.test.mjs`. They use a local stand-in for WhatsApp and need no account.

Linger maintains this plugin. It is not affiliated with or endorsed by WhatsApp or Meta. The WhatsApp name belongs to WhatsApp LLC and is used here only to identify the service. The package has no logo, because WhatsApp offers its logo files only to people who accept its [brand terms](https://www.meta.com/brand/resources/whatsapp/whatsapp-brand/).
