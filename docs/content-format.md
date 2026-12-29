# Content format

A CDCM site is a GitHub repo. Its content is JSON, markdown and images in folders, and its layouts say what each kind of content looks like and how to edit it.

```
_layouts/
    page.html              the outer page, only a design
    person.html            describes and displays everything in people/
    post.html              describes and displays everything in posts/
_data/
    menu.json              content there is only one of
    menu.edit.yml          how to edit menu.json
people/
    .template/             ignored: something to copy
    brian-reed/            an item made of several files
        details.json
        bio.md
        profile.jpg
posts/
    hello-world.md         an item in one file
```

Files and folders that start with `.` or `_`, and readmes, are never treated as items.

## Content types

A layout describes a folder when its header has a `content` setting. The folder must be at the top of the repo, and one layout describes it.

```yaml
---
content: people
edit:
  name: { type: text, required: true }
  role: { type: select, options: [Speaker, Organizer], multiple: true }
  website: url
  photo: { type: image, file: profile }
  bio: { type: wysiwyg, file: bio.md }
---
<h1>{{ page.name }}</h1>
```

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
| `reference` | The id or slug of an item in the content type named by `to` |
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

An item's id is its folder name, or its file name without the extension. A `slug` value, if it has one, is used for its address instead. Two items of one type can't share an address.

In a folder, values are in `details.json`, except those with a `file` setting.

In a single `.md` or `.html` file, values are in the header and `body` is everything below it. A single `.json` file holds only values.

### Changing the editor for one page

A page's own header can change how it's edited. `edit: code` changes the editor of the body:

```yaml
---
layout: page
title: Hand-written page
edit: code
---
```

A list of fields adds to the layout's fields, or replaces the ones it names. When nothing says otherwise, the body of a `.md` file uses `wysiwyg` and the body of an `.html` file uses `code`.

## Data files

Site settings, menus and schedules go in `_data/<name>.json`. JSON has no header, so the editor is described next to it in `_data/<name>.edit.yml`:

```yaml
type: list
fields:
  label: { type: text, required: true }
  url: { type: url, required: true }
```

A data file without an `.edit.yml` is loaded but not checked.

## Errors and warnings

Broken content is reported with the file and field to fix, and never stops the rest from being read. An error should block publishing. A warning is for something harmless, such as a value that no field describes.
