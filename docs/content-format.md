# Content format

This is for developers: people who design a site, or build tools for one. Nobody needs it to edit a site, because the website template comes with everything described here already set up.

A CDCM site is a GitHub repo with a set folder structure. Content is stored as JSON, markdown and image files, and layouts say what it looks like and how to edit it.

## Folder structure

This is a whole site, starting from the top folder of the repo. Names ending in `/` are folders.

```
my-website/
├── _layouts/                  REQUIRED  the design of the site
│   ├── index.html             REQUIRED  the main layout
│   └── posts.html             optional  the layout for posts/
│
├── _data/                     REQUIRED  content there is only one of
│   ├── site.json              REQUIRED  the site's title and settings
│   ├── menu.json              optional  the menu
│   └── menu.edit.yml          optional  how to edit menu.json
│
├── assets/                    optional  styles, scripts and shared images
│
├── pages/                     a content folder, using _layouts/index.html
│   └── about.md               one page, in a single file
│
├── posts/                     a content folder, using _layouts/posts.html
│   ├── index.html             optional  the page at /posts/ that lists them all
│   └── hello-world.md         one post, in a single file
│
└── people/                    a content folder, using its own layout
    ├── layout.html            optional  the layout for people/
    ├── index.html             optional  the page at /people/ that lists them all
    └── brian-reed/            one person, in a folder of their own
        ├── details.json
        ├── bio.md
        └── profile.jpg
```

### What's required

| Path | Rule |
| --- | --- |
| `_layouts/index.html` | Required |
| `_data/site.json` | Required, with a `title` |
| Content folders | At least one. You choose the names: `pages`, `posts` and `people` are only examples |
| Everything else | Optional |

A site that's missing something required can't be published.

### What's ignored

Inside a content folder, files and folders that start with `.` or `_` are skipped, and so are readmes. That leaves room for drafts, instructions, and a `.template/` folder to copy from.

## Content folders

Every folder at the top of the repo that has content in it is a content folder, except `assets/` and those that start with `.` or `_`.

## Layouts

A layout is the design of one item, and its header says how to edit one. For `people/`, CDCM uses the first of these it finds:

1. `people/layout.html`
2. `_layouts/people.html`
3. `_layouts/index.html`

The first two do the same job. Keep a layout next to its content, or keep all the design in one place.

A layout from step 1 or 2 is placed inside `_layouts/index.html`, so the main layout holds what every page shares, such as the menu and the footer. In step 3, the item's body goes straight into it.

This is `people/layout.html`:

```html
---
edit:
  name: { type: text, required: true }
  role: { type: select, options: [Speaker, Organizer], multiple: true }
  website: url
  photo: { type: image, file: profile }
  bio: { type: wysiwyg, file: bio.md }
---
<h1>{{ page.name }}</h1>
```

`edit` lists the fields. A main layout without it gets a `title` and a `description`. Each field is either the name of an editor (`website: url`) or a group of settings.

### Editors

| Editor | Value |
| --- | --- |
| `text`, `textarea` | Text, on one line or several |
| `wysiwyg` | Markdown |
| `code` | Text in a plain editor |
| `number`, `boolean` | A number, or true or false |
| `date` | `2026-12-31` |
| `datetime` | `2026-12-31T14:15`, with an optional time zone |
| `url` | A web address, or a path on the site such as `/about` |
| `email` | An email address |
| `color` | A color, such as `#0b7a33` |
| `select` | One of `options` |
| `reference` | The id or slug of an item in the content folder named by `to` |
| `image` | A picture in the item's folder, with `file`. Without it, the path or address as text |
| `list` | A list of text, or of groups when it has `fields` |
| `group` | Named values, described by `fields` |

### Settings

| Setting | Meaning |
| --- | --- |
| `label`, `help` | What the form shows |
| `required` | The value can't be empty |
| `max` | The most characters allowed |
| `options` | For `select` |
| `multiple` | Lets `select` and `reference` hold a list |
| `ordered` | For a `select` with `multiple`: people can also change the order |
| `to` | For `reference` |
| `file` | The value is this file in the item's folder. For an image, leave off the extension to accept any type |
| `fields` | For `list` and `group` |

### Writing a layout

Layouts are written in [Liquid](https://liquidjs.com), the language Jekyll and Jakyll use. Three things are available:

| Name | What it holds |
| --- | --- |
| `page` | The item's values, plus its `url`, its `id`, and `edit_url`, the place on GitHub to suggest a change (empty in a local preview) |
| `site` | The settings in `site.json`, a list for each content folder, such as `site.posts`, and the other data files, such as `site.data.menu` |
| `content` | In the main layout, the finished content of the page |

Values are ready to use. Markdown is already HTML, a picture is its address, and a reference is the item it points to, so `{{ page.author.name }}` works. Text is escaped for you. Lists are newest first when items have a `date`, and alphabetical when they don't.

Pieces used in several layouts go in `_includes/`: `{% include talk.html talk=talk %}`. As in Jekyll, the piece reads what it's given from `include`, such as `{{ include.talk.title }}`.

Only layouts and `index.html` pages run Liquid. In content it's plain text, so somebody suggesting an edit can't run code in the build.

## Addresses

| File | Address |
| --- | --- |
| `pages/index.md` | `/` |
| `pages/about.md` | `/about/` |
| `posts/index.html` | `/posts/` |
| `posts/hello-world.md` | `/posts/hello-world/` |
| `people/brian-reed/` | `/people/brian-reed/` |
| `404.html` | Shown when a page doesn't exist |

In layouts and menus, start links with `/`. They still work when the site is published under a path, as in `name.github.io/my-website/`. In markdown, link to the file the way GitHub does, such as `../people/brian-reed/bio.md`.

## Items

An item's id is its folder name, or its file name without the extension. A `slug` value, if it has one, is used for its address instead. Two items in one folder can't share an address.

In a folder, values are in `details.json`, except those with a `file` setting. A `body.md` is the item's `body`, even if the layout doesn't mention it.

In a single `.md` or `.html` file, values are in the header and `body` is everything below it. A single `.json` file holds only values.

### Changing the editor for one page

A page's own header can change how it's edited. `edit: code` changes the editor of the body. This is `pages/hand-written.md`:

```html
---
title: Hand-written page
edit: code
---
```

A list of fields adds to the layout's fields, or replaces the ones it names. When nothing says otherwise, the body of a `.md` file uses `wysiwyg` and the body of an `.html` file uses `code`.

## Data files

Site settings, menus and schedules go in `_data/<name>.json`. JSON has no header, so the editor is described next to it in `_data/<name>.edit.yml`. This is `_data/menu.edit.yml`:

```yaml
type: list
fields:
  label: { type: text, required: true }
  url: { type: url, required: true }
```

A data file without an `.edit.yml` is loaded but not checked, apart from `site.json`.

### Site settings

`_data/site.json` always has these fields. To add more, list them under `fields` in `_data/site.edit.yml`.

| Field | Value |
| --- | --- |
| `title` | The name of the site. Required |
| `description` | A sentence about it, for search engines |
| `url` | The address where it's published |

### Design settings

`_data/design.json` is a data file like any other. The extension shows it on its **Design** screen, to people who can publish. Layouts read it from `site.data.design`. If it has a `text` and a `background` color, the extension warns when the two are too close to read.

## Errors and warnings

Broken content is reported with the file and field to fix, and never stops the rest from being read. An error should block publishing. A warning is for something harmless, such as a value that no field describes.
