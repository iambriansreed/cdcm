# My Website

A website anyone can help edit, built with [CDCM](https://github.com/iambriansreed/cdcm).

## Set it up

1. Press **Use this template**, then **Create a new repository**. Make it public, because free GitHub accounts can only publish public repos.
2. In your new repo, go to **Settings**, then **Pages**, and set **Source** to **GitHub Actions**.
3. Go to **Actions**, open **Publish website** and press **Run workflow**.

Your site is live a minute or two later. The address is shown under **Settings**, then **Pages**.

## Edit it

| To change | Open |
| --- | --- |
| A page | `pages` |
| A post | `posts` |
| Somebody's details | their folder in `people` |
| The menu | `_data/menu.json` |
| The site's name | `_data/site.json` |

Open the file on GitHub, press the pencil, make your change and save. To add a page or a post, copy one that's there.

Anyone can do this. If you're not an owner of this repo, GitHub sends your change to them as a suggestion (a pull request). Every suggestion is checked for mistakes, and accepting it publishes the site.

## Change the design

This part is for developers. The colors are at the top of `assets/style.css`, and the layouts are in `_layouts`. The [content format](https://github.com/iambriansreed/cdcm/blob/main/docs/content-format.md) explains how they work.

To preview the site on your computer, with Node 22.12 or newer:

```
npx github:iambriansreed/cdcm dev
```

Then open http://localhost:4000. The page updates as you save.
