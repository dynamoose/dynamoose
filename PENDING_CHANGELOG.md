# Dynamoose Changelog

---

### 🚨 Breaking Changes 🚨

- A query that filters on a key attribute of the table or of the index it queries now throws an `InvalidParameter` error before it is sent. This is a condition on a hash or range key attribute that stays in the `FilterExpression`, such as `exists` or `contains` on a range key, a second condition on a key attribute, or the same in a raw condition. DynamoDB rejects such a query with `ValidationException: Filter Expression can only contain non-primary key attributes`, but some local emulators accept it, so it could pass local tests and fail against DynamoDB. For a set of values, run one query per value, or query an index where the attribute isn't a key. A key attribute of the table that the queried index only projects can still be filtered

### Maintenance

- Use ARM Java 17 for Crowdin when publishing release documentation to rrainn Cloud Pages

- Publish stable documentation releases to rrainn Cloud Pages

- Store CLA signatures on a dedicated branch so protected main does not block contributors from signing

### Features

- Added support for enabling and configuring DynamoDB Streams through Table options

### Bug Fixes

- Fixed `Model.get`, `Model.delete`, `Model.batchGet` and `Model.update` putting the attributes a schema's `set` setting adds into the request's `Key` when the key was passed as a value (`Model.get(1)`), so DynamoDB rejected the request with `The provided key element does not match the schema`. Only the hash key is sent now, as for a key passed as an object
- Fixed `deep_copy` dropping sibling properties that share the same object reference (e.g. a single `Date` used for both `createdAt` and `updatedAt`, or a single address used for both `billingAddress` and `shippingAddress`). Circular reference detection now tracks only the current ancestor path rather than every object ever visited, which also removes an infinite-recursion risk on self-referencing arrays and a shared-reference leak on class instances containing circular properties
- Fixed `dynamoose.transaction` get results skipping schema `get` modifiers. Items returned from a `transactGetItems` transaction now run attribute `get` functions the same as `Model.get`, `Model.batchGet`, `Model.query`, and `Model.scan`
- Fixed `Model.update` and `Model.transaction.update` not writing a `Combine` attribute when the model also has a `forceDefault` attribute. Both were given the same placeholder (e.g. `#a2`), so the request set the default value twice and left the combine attribute out
- Fixed `Model.update` and `Model.transaction.update` replacing an attribute that is a nested Schema with `timestamps` with just its `updatedAt` (`SET address = {"updatedAt": ...}`) when the parent schema also has `timestamps`, which deleted every other property of that attribute. Updates now set only the top-level timestamps. This also fixes such an update sending the attribute twice when it sets or removes it, and throwing `Cannot read properties of undefined (reading 'schema')` for a list of nested Schemas with `timestamps`
- Fixed `Model.update` and `Model.transaction.update` counting a combined attribute changed with `$ADD` or `$DELETE` as set when the update also set an attribute whose placeholder starts with its placeholder (`#a1` and `#a10`). The combine value was built from the amount added instead of throwing `You must update all or none of the combine attributes`
- Fixed the `expires` TTL attribute being silently dropped from every model registered against a table after the first. A model attaching to an already-constructed table did not receive the TTL attribute injection the `Table` constructor performs, so its writes stored no TTL attribute at all while DynamoDB continued to report `TimeToLiveStatus: ENABLED`. Affected every table shared by two or more distinct `Schema` objects, across `create`, `transaction.create`, and `update`
- Fixed a `Date` value in a condition throwing `Unsupported type passed` in `query`, `scan` and conditional writes. A `Date` is now sent the way its attribute stores it (milliseconds, seconds or ISO string), including in `between` and `in` and on nested attributes (`meta.when`), and a `Date` for an attribute that isn't a `Date` throws a clear `InvalidParameter` error
- Fixed `condition.not()` throwing `can not follow not()` before `in`, `between` and `beginsWith`. They are now sent as `NOT (a IN (...))`, `NOT (a BETWEEN x AND y)` and `NOT begins_with (a, x)`. A query keeps them in the `FilterExpression` for an attribute that isn't a key, and throws an `InvalidParameter` error before sending for a key attribute of the queried table or index, which DynamoDB doesn't allow in a filter
- Fixed `condition.not()` before `condition.parenthesis()` or `condition.group()` being silently ignored, so the group was applied un-negated and returned the opposite items. It is now sent as `NOT (...)`
