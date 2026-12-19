# create-nexo

Starts a project with [Nexo](https://github.com/Rtmata/nexojs), a no-magic, server-first full-stack framework for
[Bun](https://bun.sh).

```sh
bun create nexo my-app
```

It asks which template to start from, copies it into `my-app/` with `my-app` as the package's name, and says what to
run next:

```sh
cd my-app
bun install
bun run dev
```

## Templates

| Template | What it is                                                                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web`    | A server, like a site with a search or forms: a page answered on each request, a form whose answer bridge swaps in without reloading the page, and a panel. keep, boat, omino, bridge, panel, glyph. |
| `static` | Plain files for any static host: a page written to a file by the build, and a panel. windmill, omino, panel, glyph.                                                                                  |

Each one has one page, one panel, styles written with glyph, a test, `tsconfig.json` set for omino's JSX, and a
README with its commands and where to read next.

## Options

```sh
bun create nexo my-app --template web
npm create nexo my-app -- --template static
```

- `<folder>`: where to create the project; it must be new or empty. Its name becomes the package's name, so it follows
  npm's rule: lowercase letters, digits, `-`, `.` and `_` (not first).
- `--template web|static`: skips the question.

## Requirements

The project runs on Bun 1.4.5 or later. `create-nexo` itself runs on Bun or on Node 20.11 or later (`npm create` uses
Node), and has no dependencies.

## License

[MIT](LICENSE)
