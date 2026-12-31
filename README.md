<div align="center">

# Whiteboard Tutor

**Ask about anything. An AI teacher explains it on a whiteboard, writing and drawing as it goes.**

English · [繁體中文](README.zh-TW.md)

[Watch the video (47 s)](https://cdn.jsdelivr.net/gh/oscarsekai/whiteboard-tutor@main/docs/media/demo-en.mp4) · [Quick start](#quick-start) · [Guide](docs/guide.md)

<a href="https://github.com/oscarsekai/whiteboard-tutor/actions/workflows/ci.yml"><img src="https://github.com/oscarsekai/whiteboard-tutor/actions/workflows/ci.yml/badge.svg?branch=main&event=push" alt="CI"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
<a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-24%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 24+"></a>
<a href="docs/guide.md#macos-and-linux"><img src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey" alt="macOS | Linux"></a>

<img src="docs/media/demo-en.gif" width="840" alt="The teacher draws how light reflects off a soap film and asks a multiple-choice question. The learner answers, then types a question of their own, and the teacher draws the answer.">

<sub>A real lesson on “Why do soap bubbles show colors?”, taught with Claude Code. Sped up, with the waiting cut out.</sub>

</div>

Whiteboard Tutor runs on your own computer and uses the AI you already have: Claude Code, Codex or Antigravity, a model API, or a local model. There is no extra account to create.

## What a lesson is like

- **It draws while it explains.** Notes, diagrams and formulas appear stroke by stroke, in step with what the teacher is saying.
- **You can interrupt.** Type a question, raise your hand, or click any part of the board to ask about it. The teacher answers, then picks the lesson back up.
- **It checks that you follow.** The teacher asks questions along the way. If you get one wrong, it explains again in a different way.
- **You can try things yourself.** Some figures have sliders and buttons. Stop anywhere and ask about what you see.

<div align="center">
<img src="docs/media/interactive-en.gif" width="720" alt="Dragging a slider changes the thickness of the soap film, and the reflected color changes with it.">

<sub>The learner asked for a slider, and the teacher made this one during the lesson.</sub>
</div>

- **Three kinds of lesson.** *Understand* a topic, *Exam prep* that looks for your weak spots first, or *Solve a problem* with one hint at a time instead of the answer.
- **Bring your own materials.** Attach PDFs, pictures, notes or links.
- **Pick who teaches.** Five teachers with different ways of talking, from a calm professor to a gossip who has “asked around”. You can also write your own.
- **Keep the lesson.** Replay it from the start, or download it as a single HTML file that opens in any browser.

## Quick start

You need [Node.js](https://nodejs.org) 24 or later on macOS or Linux, and one AI from the [table below](#which-ai-can-i-use). On Linux, also [install the file lock tool](docs/guide.md#macos-and-linux).

```sh
git clone https://github.com/oscarsekai/whiteboard-tutor.git
cd whiteboard-tutor
npm install
npm start
```

Your browser opens the home page. Type what you want to learn and press the arrow. The first board usually takes a minute or two, because the teacher looks things up and writes a lesson plan first.

If something doesn’t start, see [Starting and stopping](docs/guide.md#starting-and-stopping).

## Which AI can I use?

| | What you need | Reads pictures | Checks facts online |
|---|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/setup) | Installed and signed in | Yes | Yes |
| [Codex](https://learn.chatgpt.com/docs/codex/cli) | Installed and signed in | Yes | Yes |
| [Antigravity](https://antigravity.google/docs/getting-started/?tab=cli) | Installed and signed in | No | Searches, but can’t confirm sources |
| Model API: Anthropic, Google, OpenAI | An API key | Depends on the model | Yes |
| OpenRouter, or any OpenAI-compatible address, such as a local model | A key or an address | Depends on the model | No |

Lessons use your own quota or API credit. You can also plug in [your own command](docs/guide.md#ai-sources).

## Your files and your data

- Lessons and API keys stay in `~/.whiteboard-tutor/` on your computer. What you type and attach is sent only to the AI you chose. If you turn on [AI pictures](docs/guide.md#ai-pictures-optional), picture descriptions also go to Google.
- The teacher reads web pages, and a web page may try to trick it. So in lessons started from the home page, an AI that runs on your computer is locked in by the operating system: it can’t open your own files, your other lessons or your model API keys. If the lock doesn’t work, that AI can’t be used.
- The board shows whether the facts were checked online, and which pages were used.

[How the file lock works, and its limits](docs/guide.md#which-files-the-teacher-can-reach)

## Good to know

- The teacher’s words appear as text. There is no voice yet.
- AI makes mistakes. Check anything important.
- Windows has not been tested. On Linux, automated tests pass, but lessons with the real agents have been tried only on macOS.
- It is made for a computer. The home page can’t be opened from a phone.
- You can also [start a lesson from inside your AI agent](docs/guide.md#starting-from-an-ai-agent), but those lessons are in Traditional Chinese only for now, and the file lock doesn’t apply: your agent keeps whatever permissions you gave it.

## Development

```sh
npm ci
npx playwright install chromium   # on Linux, with system libraries: npx playwright install --with-deps chromium
npm run typecheck
npm test
```

- Where things are: `bin/` starts the programs, `server/` is the back end, `web/` the home page and lesson page, `player/` the whiteboard player, `shared/` the rules both sides use, `references/` the teacher’s rules, and `test/` follows the same folders. [AGENTS.md](AGENTS.md) (in Chinese) goes into each one.
- `npm test` uses a fake teacher and a fake picture service, never a real AI. Tests that need the file lock are skipped, with the reason, on computers without one.
- `npm run check-teachers` uses real AI to check the three agents on your computer: it runs the source test, writes one turn, and confirms that they can’t read your personal rules or history. **It uses your AI quota.** To check only one: `npm run check-teachers -- claude` (or `codex`, `agy`).

## Security

Please report security problems privately; see [SECURITY.md](SECURITY.md).

## License

MIT

The icons that mark each company in the model menu come from [LobeHub Icons](https://github.com/lobehub/lobe-icons), under the MIT license; see `web/src/features/teachers/components/sourceIcon/LICENSE.txt`. The trademarks belong to their owners and are used here only to show which service is which.
