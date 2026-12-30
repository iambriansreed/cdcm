---
title: Get started
description: Make a website from the CDCM template and publish it on GitHub Pages.
---

You need a free GitHub account. You don't need to know any code.

## 1. Make the website

1. Add [the Chrome extension](extension.md). Press its icon, at the top right of Chrome, and choose **Make a new website**.
2. Connect your GitHub account. You only do this once.
3. Give the website a name, choose an address and press **Make it and put it online**.

A minute or two later the website is there, and the editor gives you the link. From now on, every change you accept is published by itself.

### Choose an address

- `your-name.github.io/my-conference/` works for as many websites as you like.
- `your-name.github.io` is shorter. Each account gets one of these.
- `org-name.github.io` is for a group, or for a website with a name of its own. Choose **A new organization** in the form. GitHub's own page for that opens, and the extension points at each box you have to fill in. It's free, and your website carries on by itself afterwards.

### Use your own domain

In the editor, open **Web address** and type your domain. The extension sets it up on GitHub, lists the records to add at the registrar where you bought it, and turns on the secure connection once the domain works. Visitors can't reach the website until you've added those records.

### Without the extension

1. [Make a repo from the template](https://github.com/new?template_name=cdcm-template&template_owner=iambriansreed) and choose **Public**, because free accounts can only publish public repos. Its name decides the address: `my-conference`, or `your-name.github.io` for the short one.
2. In the new repo, go to **Settings**, then **Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Go to **Actions**, open **Publish website** and press **Run workflow**. When it finishes, the address is under **Settings**, then **Pages**.

## 2. Make it yours

The extension has a form for everything on the site. Without it, open a file on GitHub, press the pencil, change something and save.

| To change | Open |
| --- | --- |
| The name, dates, city and ticket link | `_data/site.json` |
| The schedule | `_data/schedule.json` |
| A talk | `talks` |
| A speaker | their folder in `people` |
| A sponsor | their folder in `sponsors` |
| Any other page | `pages` |

## 3. Ask people to help

Every page about a talk, a person or a sponsor has a **Suggest a change to this page** link at the bottom. Send your speakers a link to their own page and ask them to fix it. With [the Chrome extension](extension.md) they get a form instead of a file.

GitHub tells you when somebody suggests something. Look it over, and press **Merge** to publish it.

## For developers

You can preview the site on your own computer with Node 22.12 or newer:

```
npx github:iambriansreed/cdcm dev
```

To change the design, or to add new kinds of content, read about [the content format](https://github.com/iambriansreed/cdcm/blob/main/docs/content-format.md) and [themes](https://github.com/iambriansreed/cdcm/blob/main/themes/README.md).
