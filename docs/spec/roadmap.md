# Roadmap

Original spec sections: §4.21 (new). Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.21 Roadmap — P1
One timeline of a project's **epics and releases by date**. It is a view over data that already exists: no new entity, no initiatives or goals layer, no dependencies or Gantt arrows. Read-only by default; the only edit is changing an epic's dates, by drag or keyboard.

**Data**
- Epic: `startDate` and `targetDate` (§4.4). Release: `targetDate` and `stage` (`releases.md`). An epic belongs to the project it was created in, or, for older epics, the project of its issues. A release belongs to one project; a future move of an issue to another project clears its release and apps (`releases.md`, Issues in a release).
- One selector, `useRoadmap(projectKey)`, returns the project's **scheduled epics** (both dates; earliest start first), **unscheduled epics** (a date missing) and **releases** (not canceled; by date). Progress is done / total issues of the epic (canceled issues left out). The epic's planned release is later (`releases.md`). The result and each epic in it keep their reference until something it shows changes, so unrelated updates re-render nothing.
- Project switch **Roadmap** (domain-model.md, Project features): default on. With it off the sidebar item and `Go to Roadmap` are hidden and the route shows "Roadmap is turned off for this project". With **Releases and apps** off the release lane is left out (later, `releases.md`). The switch asks for confirmation only when the project has dated epics.

**Route and navigation**
- `/<workspace>/p/<key>/roadmap`; search params `scale=week|month` (default month), `group=none|status|owner`, `owner` (person ids), `status` (epic states). Sidebar item **Roadmap** after Epics; ⌘K `Go to Roadmap` (`G` then `W`). Epics and releases are already in search; the page itself needs no entry.
- Header: breadcrumb `Roadmap`; on the right the scale switch (**Week | Month**), a **View options** menu (Group by, Status, Owner) and **Today**.

**Timeline** (from 900 px)
- One scroll container. A sticky **axis** on top (month names, or week starts) and a sticky lane-name column on the left. A thin line marks today; opening the page scrolls so today sits near the left third, **Today** scrolls back, and changing the scale keeps the date at the left third.
- **Top lane: releases** as diamonds on their target dates, coloured by stage; the version, or "version · name" when the release has a name, sits beside the diamond when there is room; version, name and date are in the tooltip; click opens the release.
- **One lane per epic**: a rounded bar from start to target, the title inside (truncated, and kept in view while the start is scrolled out), a progress fill in a quiet tint of the epic's colour, the owner's avatar at the end. Click opens the epic. Hover or focus shows `3 of 8 done · Oct 20 → Dec 5`. The left column holds only the epic name.
- **Group** bands use the list's group header (status or owner, with counts).
- **Unscheduled** epics sit in a group at the bottom, collapsed. Each row has **+ Set dates** (date picker): the day picked becomes the start, the target is kept if later or set four weeks on; the epic moves onto the timeline with a toast and Undo.
- **Risk marks**, no text labels: a red edge on an epic past its target and not completed. The tooltip says why. A warning glyph on an epic whose target is after the date of its planned release is later (`releases.md`).

**Edit**
- Drag a bar to move it, or its left or right edge to change start or target. Dates snap to **days** on the week scale and to **weeks** on the month scale; the new dates show live in a small tooltip, an Escape cancels. A start never passes the target.
- On release the dates are written once; a toast `Moved SSO for enterprise to Nov 3 → Dec 19` (edges: `Rescheduled …`) offers **Undo**.
- Keyboard: focus a bar, **Alt+←/→** moves it by one snap step, **Alt+Shift+←/→** moves its end. Repeated presses within a few seconds leave one toast whose Undo returns to where they began.
- A **completed** epic keeps its dates: no handles, no drag.
- Epic changes follow the epic's own rules (activity entry per changed date, §4.4).

**Performance**: bars are plain absolutely positioned elements; lanes are windowed above 60; a drag changes one transform (plus the width when resizing) on the dragged bar and writes the store only on release; hover tooltips are one shared element. Target: drag handler and frame under 16.7 ms with 80 epics.

**Narrow** (under 900 px): no axis. One list by date: epics (date range, progress, risk marks) and releases (rocket icon, stage) in date order, then the collapsed Unscheduled group. Group, scale and Today are not shown; Filter is.

**Empty**: a project with no dated epics and no releases shows "Nothing scheduled yet" and **Set epic dates**, which opens the Epics page. A filter that matches nothing offers **Clear filters**.

**Not here**: initiatives, goals, dependencies or arrows between epics, baselines, resource planning, editing anything but dates.
