# Layouts of the Robots page

Read this for step 7 of `SKILL.md`: the user wants to save, share, change or open by default a way of looking at the robots in the rFabric app.

A layout is a ListSavedView with `resourceType` `robot`: how the Robots page of the app is set up. The page title opens Layouts, and saved ones appear there. Overview and Compute health are built into the app and are not records.

1. `list-saved-views.list` with `workspaceId` and `resourceType` `robot`: reuse or change an existing one (`list-saved-views.update`).
2. `list-saved-views.create`:

```json
{
  "workspaceId": "wks_...",
  "name": "Battery by site",
  "resourceType": "robot",
  "visibility": "workspace",
  "configuration": {
    "groupBy": "site",
    "columns": ["status", "site", "batteryLevel", "lastSeen"],
    "sort": "batteryLevel",
    "filters": { "status": "attention" },
    "timeline": { "visible": true, "signal": "batteryPercent", "period": { "kind": "preset", "preset": "24h" } }
  }
}
```

- `visibility`: `personal` (only the user) or `workspace` (every member). Ask before sharing one.
- `groupBy` and `columns` take the column keys of `robots.export` (its body schema lists them); `groupBy` also takes `capability` and `none`. A minus before the `sort` key sorts descending. The app leaves out a key it does not know, so copy keys, never invent them.
- `filters`: one value per key: `status` is `attention`, `in_use`, `idle` or `unavailable`; `site` takes the site id. A layout stores no fleet filter and no list of robots.
- `timeline`: the signal drawn beside each robot (`fleet-monitoring`, step 3, explains the signals), with a preset period or `kind` `custom` with `since` and `until`.
- The name must be free among the layouts the user can see, whatever its case. Do not use Overview or Compute health: the app shows its own under those names.

`list-saved-views.set-default` makes a layout the one the page opens with, for the user alone; `list-saved-views.list-default` reads it (null: Overview) and `list-saved-views.delete-default` clears it.
