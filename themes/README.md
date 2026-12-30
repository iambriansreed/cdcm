# Themes

A theme is the whole design of a website, and nothing else. The same conference in [`template`](../template) can wear any of them, because no content knows how it looks.

```
themes/<name>/
├── _layouts/
│   ├── index.html         the frame around every page
│   ├── pages.html         a page. The home page too, when page.url is '/'
│   ├── people.html        one person
│   ├── talks.html         one talk
│   └── sponsors.html      one sponsor
├── _includes/
│   ├── people-page.html   the list at /people/
│   ├── talks-page.html    the list at /talks/
│   ├── sponsors-page.html the list at /sponsors/
│   ├── not-found.html     the 404 page
│   └── ...                any other pieces the theme wants
├── assets/                styles, fonts, icon.svg and theme images
└── _data/                 optional
    ├── design.json        the colors, fonts and logo people chose
    └── design.edit.yml    what they can choose
```

The extension shows `design.json` on its **Design** screen. Its values are in `site.data.design`, and a theme has to look right without them, because `--theme` leaves the file out.

The header of each layout says what can be edited. It's the same in every theme, so changing theme never changes what people can edit. The tests check that.

People and sponsors have pictures in one color with no background. A theme can use them as a CSS mask to give them its own colors.

## Use one

Copy its folders to the top of your repo, or keep it in a folder and point the Action's `theme` input at it.

`plain` is a simple one to start your own from.

## Preview

```
node action/bin.js dev template --theme themes/<name>
```

Then open http://localhost:4000. The page updates as you save.
