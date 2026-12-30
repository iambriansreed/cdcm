---
title: The Chrome extension
description: Edit a CDCM website on GitHub with forms and a real text editor. No code, and no files to find.
---

GitHub shows you files. This shows you the talk, the person or the page inside them, with a box for each thing you can change.

![A talk open in the editor, with its title, speakers, kind, summary and text](../assets/shots/editor-talk.webp)

## Install it

It isn't in the Chrome Web Store yet, so for now you add it by hand. This takes a minute.

1. [Download the extension](/cdcm-extension.zip) and open the zip file. You get a folder called `cdcm-extension`. Keep it somewhere it won't be deleted.
2. In Chrome, go to `chrome://extensions` and turn on **Developer mode**, at the top right.
3. Press **Load unpacked** and choose the folder.

## Use it

Go to the repo of any CDCM website, such as [the demo](https://github.com/iambriansreed/cdcm-demo), and press **Edit this website** at the bottom right. The editor opens in its own tab, so the repo stays where it was. The CDCM icon in Chrome's toolbar does the same, and tells you when there's nothing to edit.

The first time, it asks you to connect your GitHub account. GitHub wants a short code for that, and the extension shows it right next to the boxes, with a button to copy it.

If you follow a **Suggest a change to this page** link on a website, the extension offers to open that page in the editor.

### Find what you want to change

Everything on the website is listed at the side: pages, people, talks, and settings such as the menu.

![The list of people, each with their picture](../assets/shots/editor-people.webp)

### Change it

Dates get a calendar, speakers get a list to pick from, and text looks the way it will read. Drop in a new picture and it's made the right size for the web.

![The schedule, with the entry for lunch open](../assets/shots/editor-schedule.webp)

### Change many at once

Check several things in a list, or all of them, and a menu appears. There you can change one box in all of them, replace a word, copy them, or remove them. The menu next to the search shows part of a list, such as the people without a picture.

**Spreadsheet** downloads a list as a CSV file, for Excel, Numbers or Google Sheets. Upload it again and you see what's new and what's different before anything changes. The file is read in your browser and isn't sent anywhere.

### See it first

The preview next to the form shows the page as it will look, and changes while you type. Links in it work, and it can show the page on a phone. **Preview**, at the top, hides it.

![A person's page in the editor, with a preview of the page next to the form](../assets/shots/editor-preview.webp)

### Send it

You can change several things and send them together. If something's missing, the editor says what and where before it lets you.

![Two changes ready to send as one suggestion](../assets/shots/editor-save.webp)

If it isn't your website, your changes go to the owners as a suggestion. To do that, GitHub keeps a copy of the repo (a fork) in your account. If it is, you can press **Publish now** instead, and the editor shows how far it is until your change is live. Changes you haven't sent yet are kept in your browser.

**View site** opens the published website at the page you're editing. Changes show up there once they're published.

### Make a new website

Press the CDCM icon and choose **Make a new website**. You fill in a name and an address, and the extension copies the template to your account and puts it online.

If you made the repo yourself and it isn't online yet, the editor shows a **Put it online** button.

A few things only work on GitHub's own pages, such as making an organization. There, the extension points at the next box or button, one at a time. It never presses anything for you.

### Choose the boxes

If it's your website, **Forms** at the side decides which boxes there are for a person, a talk or a setting, what goes in each, and which have to be filled in. A new box shows up on the website once the design uses it.

### Change the design

**Design** has the colors, the fonts, a logo, and what the home page shows in which order. If you know HTML, the same screen opens the code of every layout, with the preview next to it. The editor won't publish code that would break the website.

![The Design screen, with light colors and another font in the preview](../assets/shots/editor-design.webp)

### Use your own domain

Open **Web address** at the side of the editor. The extension does GitHub's part, and shows the records to copy to the registrar where you bought the domain.

## What it can see

The extension has no server. It talks to GitHub from your browser and to nobody else, and your sign-in stays on your computer. It can change public repos you have access to, and only does when you say so. It can't see private repos. It can see which organizations you're in, so you can pick one for a new website, and it can't change anything about them.

To disconnect it, press **Sign out** in the editor. You can also remove CDCM from [your GitHub settings](https://github.com/settings/applications).

## For developers

The forms come from the `edit` part of each layout, so a new kind of content gets its own form without changing the extension. **Forms** in the editor changes that part for you. The [content format](https://github.com/iambriansreed/cdcm/blob/main/docs/content-format.md) lists every kind of box. The code is [on GitHub](https://github.com/iambriansreed/cdcm/tree/main/packages/extension).
