# Dynamoose Changelog

---

### Maintenance

- Use ARM Java 17 for Crowdin when publishing release documentation to rrainn Cloud Pages

- Publish stable documentation releases to rrainn Cloud Pages

- Store CLA signatures on a dedicated branch so protected main does not block contributors from signing

### Features

- Added support for enabling and configuring DynamoDB Streams through Table options

### Bug Fixes

- Fixed reading an item dropping an attribute with several types that has an `alias` (or `map`/`aliases`) on its types. The attribute was renamed to a key made of its types' empty `defaultAlias` values (`","`) instead of to its alias. Saving through an alias that is a list (`"aliases": ["p", "q"]`) on such an attribute now works too
- Fixed a schema throwing `Only defaultMap or defaultAlias can be specified per attribute.` for an attribute with several types that has the same `defaultMap` or `defaultAlias` on each type. Different values on different types, or both settings, still throw
- Fixed saving an item whose attribute with several types gets its `default` value: the attribute's `set`, `validate` and `enum` settings were looked up for all its types at once, so the save failed with a `ValidationError` or `modifierFunction is not a function`. The default value now picks the type, as a value passed in does
- Fixed an attribute whose types are given as its `type` setting (`{"type": [{"type": Object, "schema": {...}}, ...]}`) losing every nested attribute when saved and read. It now works as the same types given as a list
- Fixed saving and reading an item dropping the properties of the maps in a list for an attribute with several types when an earlier type also has something at the list's element path, such as `[{"type": Set, "schema": [String]}, {"type": Array, "schema": [{"type": Object, "schema": {"name": String}}]}]`. `[{"name": "Bob"}]` was saved and read as `[{}]`. The schema now looks up a nested attribute in the type that has the whole path, and lists the nested attributes of each of an attribute's types within that type
- Fixed reading an item dropping the elements of a list stored in an attribute whose types list a `Set` before an `Array` (`[{"type": Set, ...}, {"type": Array, ...}]`). The attributes the schema names were found as if the item was being saved, where a `Set` accepts an array, so the list elements were removed as unknown attributes. Converting an item now also walks it once instead of twice to find the type of each value, no longer resolves the `Schema` module for every value it checks, and no longer looks through each item for custom types, `get` or `set` functions or aliases when the schema has none. The schema's attribute tree and alias table are built once per schema instead of for each item, and an item a read returns in DynamoDB's format is no longer walked to check that format or copied before it is converted. Together these make reading items faster
- Fixed `Model.get`, `Model.delete`, `Model.batchGet` and `Model.update` putting the attributes a schema's `set` setting adds into the request's `Key` when the key was passed as a value (`Model.get(1)`), so DynamoDB rejected the request with `The provided key element does not match the schema`. Only the hash key is sent now, as for a key passed as an object
- Fixed `deep_copy` dropping sibling properties that share the same object reference (e.g. a single `Date` used for both `createdAt` and `updatedAt`, or a single address used for both `billingAddress` and `shippingAddress`). Circular reference detection now tracks only the current ancestor path rather than every object ever visited, which also removes an infinite-recursion risk on self-referencing arrays and a shared-reference leak on class instances containing circular properties
- Fixed `dynamoose.transaction` get results skipping schema `get` modifiers. Items returned from a `transactGetItems` transaction now run attribute `get` functions the same as `Model.get`, `Model.batchGet`, `Model.query`, and `Model.scan`
- Fixed `Model.update` and `Model.transaction.update` not writing a `Combine` attribute when the model also has a `forceDefault` attribute. Both were given the same placeholder (e.g. `#a2`), so the request set the default value twice and left the combine attribute out
- Fixed `Model.update` and `Model.transaction.update` replacing an attribute that is a nested Schema with `timestamps` with just its `updatedAt` (`SET address = {"updatedAt": ...}`) when the parent schema also has `timestamps`, which deleted every other property of that attribute. Updates now set only the top-level timestamps. This also fixes such an update sending the attribute twice when it sets or removes it, and throwing `Cannot read properties of undefined (reading 'schema')` for a list of nested Schemas with `timestamps`
- Fixed `Model.update` and `Model.transaction.update` counting a combined attribute changed with `$ADD` or `$DELETE` as set when the update also set an attribute whose placeholder starts with its placeholder (`#a1` and `#a10`). The combine value was built from the amount added instead of throwing `You must update all or none of the combine attributes`
- Fixed the `expires` TTL attribute being silently dropped from every model registered against a table after the first. A model attaching to an already-constructed table did not receive the TTL attribute injection the `Table` constructor performs, so its writes stored no TTL attribute at all while DynamoDB continued to report `TimeToLiveStatus: ENABLED`. Affected every table shared by two or more distinct `Schema` objects, across `create`, `transaction.create`, and `update`
- Fixed loading `dynamoose/dist/Table` before any other dynamoose module throwing `Class extends value undefined is not a constructor or null`. `Model` now requires `Instance` when a model creates its table, not when `Model` loads
