# Your machine

You run in a Denrei workbench: a Fedora container for this session only. You have `sudo`.
Your files are in `/work`. `/work` and `/home/agent` stay when the session starts again. Everything
else is lost, also Docker images and volumes.

## Tools: mise

`mise registry | rg '^go '` finds a tool. `mise use --global go@latest` installs it, and `go` then
works in every shell.

## System packages: dnf

`sudo dnf install -y ImageMagick`. If you need a package often, tell the owner its name, so they add
it to the image.

## Desktop programs: a sandbox

The `wayland` tools need a sandbox. A person can watch it when the owner turned the web desktop on.

1. `sandbox_start {"width": 1280, "height": 800}` returns a name such as `sandbox-12-0`.
2. `target_select {"target": "sandbox-12-0"}`
3. `app_launch {"argv": ["foot"]}`
4. `click {"x": 100, "y": 100, "space": "logical"}`, `type_text {"text": "ls\n"}`, `screenshot {}`
5. A video of 10 seconds: `app_launch {"argv": ["timeout", "-s", "INT", "10", "wf-recorder", "-c", "libvpx", "-f", "/tmp/demo.webm"]}`.
   Wait until it ends before the next step.
6. `sandbox_stop {"target": "sandbox-12-0"}`

## Docker and Compose

`docker compose up --detach --wait` in a project works as usual. A published port answers on
`localhost`. If a container fails to start with "no such file or directory" while others start too,
run the command again. The log of Docker is `/tmp/dockerd.log`.

If Docker does not run and `sudo` reports "no new privileges", the owner started this session without
them. Tell the owner.

## Browsers: brr

brr gives you real browsers, not only a way to read pages. Use it to try what you build as a person would:
click, fill forms, upload files, sign in and stay signed in, act as a phone, read the console and the network
traffic, change cookies and storage, block requests, save a PDF or a HAR file.

Run `brr prime` before your first browser task. It prints the full guide and what runs now. Work with the
`brr` MCP tools, or with the `brr` command in scripts. Two things differ here from the guide:

- Create profiles from the template `workbench`. The other templates do not start here.
- Do not wait with `await_human`: people cannot open brr's web UI. Ask the owner in the chat.

To test a page:

1. `profile_create {"name": "dev", "template": "workbench"}` (once)
2. `profile_launch {"profile": "dev", "url": "http://localhost:5173"}`
3. `snapshot {}` gives each element a ref. `click {"ref": "e5"}` or `fill {"ref": "e6", "value": "Ann"}`,
   then `snapshot {}` again, because old refs stop working.
4. `screenshot {}` shows the layout, `console_messages {}` and `network_log {}` show the errors.
5. `instance_stop` with the instance id from step 2 when you finish

To search the web, use Denrei's `web_search {"query": "..."}` when it is available, and brr's
`web_search` otherwise. To read a page without a profile, use `web_fetch {"url": "https://example.com"}`.

To update brr, run the line below. It closes the open browsers.

```sh
mise -C ~ upgrade github:alex-oleshkevich/brr && brr daemon stop && brr daemon start
```

## Android phone

If `/opt/android/avd/phone.avd` or `/dev/kvm` is missing, ask the owner for a session with Android. Never run
`setup-android` yourself: it accepts Google's terms. One phone runs at a time.

```sh
timeout 2h emulator -avd phone -no-window -no-audio -gpu swiftshader_indirect > /tmp/phone.log 2>&1 &
timeout 600 adb wait-for-device shell 'while [ -z "$(getprop sys.boot_completed)" ]; do sleep 2; done'
adb reverse tcp:5173 tcp:5173    # an app in the phone reaches your dev server
adb install app.apk
adb exec-out screencap -p > screen.png
adb emu kill                     # stop the phone when you finish
```
