# Dynamoose Changelog

---

### Maintenance

- Use ARM Java 17 for Crowdin when publishing release documentation to rrainn Cloud Pages

- Publish stable documentation releases to rrainn Cloud Pages

- Store CLA signatures on a dedicated branch so protected main does not block contributors from signing
### 🚨 Breaking Changes 🚨

- `Item.save` (and `Model.create`) now applies custom type conversion and the schema's `alias`, `aliases` and `map` names to the item it resolves with, so custom typed attributes (such as `Date`) and aliased attributes are returned in the same representation as `Model.get`. Previously `save` resolved with the underlying DynamoDB representation (for example a `number` for `Date` attributes, and `pk` for an attribute aliased `email`) while `get` resolved with the custom type (a `Date` instance) and the alias

### Features

- Added support for enabling and configuring DynamoDB Streams through Table options
- Added a `merge` setting to `Model.update`. Passing `{"merge": true}` updates a nested object in place by writing each provided property to its own document path (`SET attr.sub = :v`), matching how a nested attribute update is expressed against DynamoDB directly, instead of replacing the whole attribute as a map. The default behavior is unchanged

### Bug Fixes

- Fixed an empty list (`[]`) of an attribute whose list elements are `required` failing with `ValidationError: tags.0 is a required property`, in `item.save`, `Model.create` and `Model.update`, including empty lists inside a list. Also fixed an empty list of an attribute whose list elements have a `default` being saved with one element set to that default instead of empty. A list of objects already behaved this way, and a missing list is unchanged
- Fixed a map attribute with properties named by numbers (such as `{"0": String, "3": Number}`) being read as a list. Saving such an item failed with `TypeError: node.forEach is not a function` when the map had a `"0"` property, and otherwise each number-named property took its type, `required`, `default`, `enum` and other settings from the `"0"` property, and an unknown number-named property wasn't removed. A number in an attribute path is now a list index only where the schema has a list
- Fixed `Model.get`, `Model.delete`, `Model.batchGet` and `Model.update` putting the attributes a schema's `set` setting adds into the request's `Key` when the key was passed as a value (`Model.get(1)`), so DynamoDB rejected the request with `The provided key element does not match the schema`. Only the hash key is sent now, as for a key passed as an object
- Fixed `deep_copy` dropping sibling properties that share the same object reference (e.g. a single `Date` used for both `createdAt` and `updatedAt`, or a single address used for both `billingAddress` and `shippingAddress`). Circular reference detection now tracks only the current ancestor path rather than every object ever visited, which also removes an infinite-recursion risk on self-referencing arrays and a shared-reference leak on class instances containing circular properties
- Fixed `dynamoose.transaction` get results skipping schema `get` modifiers. Items returned from a `transactGetItems` transaction now run attribute `get` functions the same as `Model.get`, `Model.batchGet`, `Model.query`, and `Model.scan`
- Fixed `Model.update` and `Model.transaction.update` not writing a `Combine` attribute when the model also has a `forceDefault` attribute. Both were given the same placeholder (e.g. `#a2`), so the request set the default value twice and left the combine attribute out
- Fixed `Model.update` and `Model.transaction.update` replacing an attribute that is a nested Schema with `timestamps` with just its `updatedAt` (`SET address = {"updatedAt": ...}`) when the parent schema also has `timestamps`, which deleted every other property of that attribute. Updates now set only the top-level timestamps. This also fixes such an update sending the attribute twice when it sets or removes it, and throwing `Cannot read properties of undefined (reading 'schema')` for a list of nested Schemas with `timestamps`
- Fixed `Model.update` and `Model.transaction.update` counting a combined attribute changed with `$ADD` or `$DELETE` as set when the update also set an attribute whose placeholder starts with its placeholder (`#a1` and `#a10`). The combine value was built from the amount added instead of throwing `You must update all or none of the combine attributes`
- Fixed the `expires` TTL attribute being silently dropped from every model registered against a table after the first. A model attaching to an already-constructed table did not receive the TTL attribute injection the `Table` constructor performs, so its writes stored no TTL attribute at all while DynamoDB continued to report `TimeToLiveStatus: ENABLED`. Affected every table shared by two or more distinct `Schema` objects, across `create`, `transaction.create`, and `update`
- Fixed `Model.update` corrupting arrays, Sets, and Buffers nested inside a map attribute. These values were traversed as if they were nested maps, which produced document paths keyed by array indices or byte offsets, and silently dropped Sets from the update entirely
- Fixed `Item.attributesWithSchema` throwing `node.forEach is not a function` when an object was supplied for an attribute the schema defines as an array
- Fixed `Model.update` rejecting partially specified nested attributes at the type level. Update bodies are now typed as `DeepPartial<T>`
- Fixed the `save` callback being invoked a second time when the supplied callback itself threw an error
