# Content format

A CDCM site is a GitHub repo with a set folder structure. Content is stored as JSON, markdown and image files, and each content folder has a layout that says what its content looks like and how to edit it.

## Folder structure

This is a whole site, starting from the top folder of the repo. Names ending in `/` are folders.

```
my-website/
├── _layouts/                  REQUIRED
│   └── layout.html            REQUIRED  the design around every page
│
├── _data/                     REQUIRED  content there is only one of
│   ├── site.json              REQUIRED  the site's title and settings
│   ├── menu.json              optional  the menu
│   └── menu.edit.yml          optional  how to edit menu.json
│
├── pages/                     a content folder
│   ├── layout.html            REQUIRED  how one page looks and how it's edited
│   └── about.md               one page, in a single file
│
├── posts/                     a content folder
│   ├── layout.html            REQUIRED  how one post looks and how it's edited
│   ├── index.html             optional  the page at /posts/ that lists them all
│   └── hello-world.md         one post, in a single file
│
└── people/                    a content folder
    ├── layout.html            REQUIRED  how one person looks and how they're edited
    ├── index.html             optional  the page at /people/ that lists them all
    └── brian-reed/            one person, in a folder of their own
        ├── details.json
        ├── bio.md
        └── profile.jpg
```

### What's required

| Path | Rule |
| --- | --- |
| `_layouts/layout.html` | Required |
| `_data/site.json` | Required, with a `title` |
| Content folders | At least one. You choose the names: `pages`, `posts` and `people` are only examples |
| `layout.html` in each content folder | Required. It's what makes a folder a content folder |
| Everything else | Optional |

A site that's missing something required can't be published. A content folder with nothing in it yet gets a warning.

### What's ignored

Inside a content folder, files and folders that start with `.` or `_` are skipped, and so are readmes. That leaves room for drafts, instructions, and a `.template/` folder to copy from.

## Content folders

A folder at the top of the repo is a content folder when it has a `layout.html` in it. That file is the design for one item, and its header says how to edit one.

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

The result goes inside `_layouts/layout.html`, which holds the parts every page shares, such as the menu and the footer.

`edit` lists the fields. Each is either the name of an editor (`website: url`) or a group of settings.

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
| `to` | For `reference` |
| `file` | The value is this file in the item's folder. For an image, leave off the extension to accept any type |
| `fields` | For `list` and `group` |

## Items

An item's id is its folder name, or its file name without the extension. A `slug` value, if it has one, is used for its address instead. Two items in one folder can't share an address.

In a folder, values are in `details.json`, except those with a `file` setting.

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

## Errors and warnings

Broken content is reported with the file and field to fix, and never stops the rest from being read. An error should block publishing. A warning is for something harmless, such as a value that no field describes.
