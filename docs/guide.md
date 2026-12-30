# Guide

[← README](../README.md) | English | [繁體中文](guide.zh-TW.md)

- [Starting and stopping](#starting-and-stopping)
- [Teachers](#teachers)
- [AI sources](#ai-sources)
- [Which files the teacher can reach](#which-files-the-teacher-can-reach)
- [Materials](#materials)
- [Where your data is](#where-your-data-is)
- [Was it checked online?](#was-it-checked-online)
- [AI pictures (optional)](#ai-pictures-optional)
- [macOS and Linux](#macos-and-linux)
- [Starting from an AI agent](#starting-from-an-ai-agent)

## Starting and stopping

- The first start takes a little longer because it builds the web page. Your browser then opens the home page.
- The address printed in the terminal works only once. To use another browser, or if the page says the tab is no longer signed in, run `npm start` again.
- The default port is 4317. If it is taken, another one is used and printed. To choose one yourself: `npm start -- --port 5000`.
- To stop, press Ctrl+C in that terminal. Lessons are saved, and you can continue them next time.
- After updating the code, stop it and run `npm install` and `npm start` again.
- Switch between 中文 and English at the top right of the home page. The teacher teaches in that language too. Lessons you have already started keep their language.
- Startup messages in the terminal are in Chinese and English. The logs, the code comments and the rules given to the teacher are in Traditional Chinese.

## Teachers

The teacher you pick decides how things are said, not which AI writes them. Five are built in:

| ID | Teacher | Style |
|---|---|---|
| `steady` | Professor Wen | Calm and precise (default) |
| `gossip` | Scoop | Loves the inside story |
| `detective` | Detective | Follows the clues |
| `chef` | Chef | All about prep and timing |
| `fixer` | Fixer | Takes things apart |

You can also create your own on the home page or during a lesson: write a name and how they talk, pick a color, and hear a sample first. This only changes the way of talking. Checking facts, what counts as correct, and how questions are asked follow the same rules for every teacher. If you change teachers during a lesson, the new one takes over next turn.

## AI sources

An AI writes the lesson, and you choose which one. On the home page, click the model name and pick from the menu that opens. To set up a source, use the settings button in that menu to open “What does your teacher run on?”. A source that has not been tested is checked first (does it start, does the file lock work, are its tools off, is the format right) and is used only if it passes. You can also change the AI for a single lesson while it is running.

| Source | What you need | Reads pictures | Checks facts online | Opens links you attach |
|---|---|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/setup) | `claude` installed and signed in | Yes | Yes | Yes |
| [Codex](https://learn.chatgpt.com/docs/codex/cli) | `codex` installed and signed in | Yes | Yes | Yes |
| [Antigravity](https://antigravity.google/docs/getting-started/?tab=cli) | `agy` installed and signed in | No | It searches, but lessons are marked as not checked | No |
| Your own command | A program that reads standard input and prints the result to standard output | No | No | No |
| Model API: Anthropic, Google | An API key and a model name | Depends on the model | Yes | Yes |
| Model API: OpenAI | An API key and a model name | Depends on the model | Yes | No |
| Model API: OpenRouter, or an OpenAI-compatible address (including local models) | An address or key, and a model name | Depends on the model | No | No |

- **Agent on this computer**: install it (the links in the table explain how) and sign in from the terminal first. Once it can hold a normal conversation, the home page finds it. Your sign-in details are never read or copied here. Codex starts playing only after the whole turn is written; the other two play while they write.
- **Your own command**: enter the full path of the program and one argument per line. No shell is involved. The teaching rules and the lesson arrive on standard input. For permissions, see the next section.
- **Model API**: the key is stored only on this computer, readable only by your user account, and sent only to the service you chose. For a local model choose “OpenAI-compatible address”, for example `http://localhost:11434/v1`; the key can be left empty.

What happens in the lesson and the materials you attach are sent to the AI you chose.

## Which files the teacher can reach

The teacher goes online and may read a web page that tries to trick it. So the program itself limits which files it can reach, instead of just asking it in the rules not to look.

- The teacher sees only what you type and the materials you attach. It can’t open files on your computer by itself.
- A teacher that runs on your computer always runs inside an operating system **file lock**. By default it can read and write nothing. Only system programs, its own program, a temporary folder for this one use, and the files it needs to sign in are opened. If it signs in through the system keychain, the keychain file has to be opened too; its contents are encrypted, and using any other item still needs macOS to allow it.
- It can’t read your other lessons, your API keys, or the personal rules and history you keep for that agent. It also can’t connect to services on this computer or your local network.
- Apps and plugins connected to your AI account (mail, cloud drives, remote file access) run somewhere else, where the file lock can’t reach. So they are turned off for lessons. Searching the web and opening pages are the only tools allowed; if the teacher uses anything else, it is stopped right away.
- If the file lock doesn’t work, that source can’t be picked. There is no “run anyway”. You can use a model API instead.

These limits cover lessons started from the home page. When you [start from an AI agent](#starting-from-an-ai-agent), the teacher is your own agent, and its permissions are whatever you set there.

### Your own command: open folders

By default your own command can read only that one executable. If it needs other files, such as settings, or an interpreter or packages in your home folder, list them under “Open folders”, one full path per line.

> **The program can read, change and delete everything in a folder you list, and send it over the internet.** List only folders it really needs, and never one that holds private documents.

- You can’t list your home folder or anything above it, the folder that holds your lessons or API keys, or this project’s own folder (or anything inside or above it), not even through a link.
- If a folder or the program moves after you save, the source is turned off and you are asked to enter it again.
- It has to reach the internet through the `HTTP_PROXY`/`HTTPS_PROXY` environment variables; a program that ignores them can’t connect. It can’t reach services on this computer or your local network, so use “Model API” for a local model.

## Materials

You can attach PDFs, images (png, jpg, webp, gif), plain text (txt, md) and links. Each file can be up to 20 MB, and a lesson can have up to 150,000 characters and 20 pictures in total.

- Images and scanned PDFs need an AI that can read pictures. Links need one that can open web pages. If something doesn’t fit, you are told which item it is.
- Remove the password from a protected PDF first.
- Materials you attach without starting a lesson are deleted after 24 hours.

## Where your data is

Lessons, teacher settings and model API keys are in `~/.whiteboard-tutor/`, never in this folder. Nothing is uploaded except what is sent to the AI you chose during a lesson, and the picture descriptions sent to the optional [picture service](#ai-pictures-optional). Lessons are in `lessons/`, one folder each. To use another location, set the `WHITEBOARD_TUTOR_HOME` environment variable.

A lesson you delete on the home page goes to “Recently deleted”. You can restore it from there, and it is never emptied automatically.

## Was it checked online?

For lessons started from the home page, the board and the review show whether facts were looked up:

- “Sources: N”: the links listed in the lesson plan really appear in the AI’s browsing record. Open it to see them.
- “Partly checked online”: facts were checked while preparing, but a later turn was written by a source that can’t go online.
- “Not checked online”: nothing was looked up, or none of the listed links match the record.

One limit: Antigravity (tested with version 1.6.2, December 2026) records only what it searched for, not which pages it found, and it has no tool for opening a page. Lessons it prepares are therefore marked as not checked online, and you can’t give it links. For either of those, use Claude Code or Codex.

## AI pictures (optional)

Without any setup, the teacher draws vector pictures itself. For AI-generated pictures, get a Gemini API key and set it as the `GEMINI_API_KEY` environment variable, or put one line in `~/.config/whiteboard-tutor/env`:

```
GEMINI_API_KEY=your key
```

Then run `npm start` again. Pictures are billed to your account. The teacher can’t reach this key, and the lesson goes on even if a picture fails.

## macOS and Linux

**macOS**: the file lock uses the built-in `sandbox-exec`. There is nothing to install.

**Linux**: the file lock uses bubblewrap (the `bwrap` command).

```sh
sudo apt install bubblewrap      # Debian, Ubuntu
sudo dnf install bubblewrap      # Fedora
```

Ubuntu 24.04 doesn’t let `bwrap` create its isolated environment by default, and the home page will say so. Create `/etc/apparmor.d/bwrap` with:

```
abi <abi/4.0>,
include <tunables/global>

profile bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
  include if exists <local/bwrap>
}
```

Then run `sudo systemctl reload apparmor` and start again with `npm start`. This lets every program on the computer that uses `bwrap` create an isolated environment. If you would rather not change system settings, use only model APIs; they don’t need the file lock.

What has been tested: the file lock on macOS and Ubuntu 24.04; lessons with real accounts for the three agents on macOS only. On Linux, Codex can’t renew its sign-in from inside the lock, so sign in again from the terminal when it expires.

## Starting from an AI agent

> Lessons started this way are in Traditional Chinese only for now. For a lesson in English, use the home page.

You can also skip the home page and have the lesson inside your AI agent. Run `npm install` in this folder, put the folder in your agent’s skills directory, and say “I want to learn X”. For Claude Code, for example, run this in the folder:

```sh
mkdir -p ~/.claude/skills
ln -s "$PWD" ~/.claude/skills/whiteboard-tutor
```

The agent prints `http://localhost:<port>/` when it opens the board. These lessons also show up on the home page, where you can continue them later. Inside an agent only the five built-in teachers are available; for another style, describe it to the agent in one sentence.
