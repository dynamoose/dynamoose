const dynamoose = require("../dist");
const util = require("util");
const {Query} = require("../dist/ItemRetriever");
const {internalProperties} = require("../dist/Internal").default.General;
const CustomError = require("../dist/Error").default;

describe("Query", () => {
	beforeEach(() => {
		dynamoose.Table.defaults.set({"create": false, "waitForActive": false});
	});
	afterEach(() => {
		dynamoose.Table.defaults.set({});
	});

	let queryPromiseResolver, queryParams;
	beforeEach(() => {
		dynamoose.aws.ddb.set({
			"query": (request) => {
				queryParams = request;
				return queryPromiseResolver();
			}
		});
	});
	afterEach(() => {
		dynamoose.aws.ddb.revert();
		queryPromiseResolver = null;
		queryParams = null;
	});

	let Model;
	beforeEach(() => {
		Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "favoriteNumber": Number});
		new dynamoose.Table("Cat", [Model]);
	});

	describe("Model.query", () => {
		it("Should return a function", () => {
			expect(Model.query).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query()).toBeInstanceOf(Query);
		});

		it("Should have correct class name", () => {
			expect(Model.query().constructor.name).toEqual("Query");
		});

		it("Should set pending key if string passed into query function", () => {
			const id = "id";
			const query = Model.query(id);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({"key": id});
		});

		it("Should set filters correctly for object passed into query function", () => {
			const query = Model.query({"name": {"eq": "Charlie"}, "id": {"le": 5}});
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"name": {"type": "EQ", "value": "Charlie"}}, {"id": {"type": "LE", "value": 5}}]);
		});

		it("Should throw error if unknown comparison operator is passed in", () => {
			expect(() => Model.query({"name": {"unknown": "Charlie"}})).toThrow("The type: unknown is invalid for the query operation.");
		});
	});

	describe("query.exec", () => {
		it("Should be a function", () => {
			expect(Model.query().exec).toBeInstanceOf(Function);
		});

		it("Should return a promise", () => {
			queryPromiseResolver = () => ({"Items": []});
			expect(Model.query("name").eq("Charlie").exec()).toBeInstanceOf(Promise);
		});

		const functionCallTypes = [
			{"name": "Promise", "func": (func) => func},
			{"name": "Callback", "func": (func) => util.promisify(func)}
		];
		functionCallTypes.forEach((callType) => {
			describe(callType.name, () => {
				it("Should should throw an error if table not initialized", async () => {
					const Movie = dynamoose.model("Movie", {"id": Number, "name": String});
					new dynamoose.Table("Movie", [Movie], {
						"initialize": false
					});

					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}]});
					await expect(callType.func(Movie.query().exec).bind(Movie.query())()).rejects.toThrow("Table Movie has not been initialized.");
				});

				it("Should return correct result", async () => {
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}]});
					expect((await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).map((item) => ({...item}))).toEqual([{"id": 1, "name": "Charlie"}]);
				});

				it("Should return correct result when passing in raw condition", async () => {
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}]});
					const condition = new dynamoose.Condition({
						"FilterExpression": "name = :name",
						"ExpressionAttributeValues": {
							":name": {"S": "Charlie"}
						},
						"ExpressionAttributeNames": {
							"#name": "name"
						}
					});
					expect((await callType.func(Model.query(condition).using("name-global-index").exec).bind(Model.query(condition).using("name-global-index"))()).map((item) => ({...item}))).toEqual([{"id": 1, "name": "Charlie"}]);
				});

				it("Should return undefined for expired object", async () => {
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "ttl": {"N": "1"}}]});
					Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}});
					new dynamoose.Table("Cat", [Model], {"expires": {"ttl": 1000, "items": {"returnExpired": false}}});
					expect((await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).map((item) => ({...item}))).toEqual([]);
				});

				it("Should return expired object if returnExpired is not set", async () => {
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "ttl": {"N": "1"}}]});
					Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}});
					new dynamoose.Table("Cat", [Model], {"expires": {"ttl": 1000}});
					expect((await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).map((item) => ({...item}))).toEqual([{"id": 1, "name": "Charlie", "ttl": new Date(1000)}]);
				});

				it("Should return correct result if unknown properties are in DynamoDB", async () => {
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "age": {"N": "1"}}]});
					expect((await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).map((item) => ({...item}))).toEqual([{"id": 1, "name": "Charlie"}]);
				});

				it("Should return correct result if using custom types", async () => {
					Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "birthday": Date});
					new dynamoose.Table("Cat", [Model]);
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "birthday": {"N": "1"}}]});
					expect((await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).map((item) => ({...item}))).toEqual([{"id": 1, "name": "Charlie", "birthday": new Date(1)}]);
				});

				it("Should return correct result for saveUnknown", async () => {
					Model = dynamoose.model("Cat", new dynamoose.Schema({"id": Number, "name": {"type": String, "index": {"type": "global"}}}, {"saveUnknown": true}));
					new dynamoose.Table("Cat", [Model]);
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "age": {"N": 10}}]});
					expect((await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).map((item) => ({...item}))).toEqual([{"id": 1, "name": "Charlie", "age": 10}]);
				});

				it("Should return correct metadata in result", async () => {
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}], "Count": 1, "QueriedCount": 1});
					const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
					expect(result.lastKey).toEqual(undefined);
					expect(result.count).toEqual(1);
					expect(result.queriedCount).toEqual(1);
					expect(result.timesQueried).toEqual(1);
				});

				it("Should return correct lastKey", async () => {
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}], "Count": 1, "QueriedCount": 1, "LastEvaluatedKey": {"id": {"N": "5"}}});
					const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
					expect(result.lastKey).toEqual({"id": 5});
				});

				it("Should send correct request on query.exec", async () => {
					queryPromiseResolver = () => ({"Items": []});
					await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"}
						},
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should send correct request on query.exec if querying main key", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": String, "age": Number});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("id").eq("HelloWorld").exec).bind(Model.query("id").eq("HelloWorld"))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"ExpressionAttributeNames": {
							"#qha": "id"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "HelloWorld"}
						},
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should send correct request on query.exec using string if querying main key with aliased name", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const User = dynamoose.model("User", {"pk": {"type": String, "alias": "email"}});
					new dynamoose.Table("User", [User]);
					await callType.func(User.query("email").eq("john@john.com").exec).bind(User.query("email").eq("john@john.com"))();
					expect(queryParams).toEqual({
						"TableName": "User",
						"ExpressionAttributeNames": {
							"#qha": "pk"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "john@john.com"}
						},
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should send correct request on query.exec using object if querying main key with aliased name", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const User = dynamoose.model("User", {"pk": {"type": String, "alias": "email"}});
					new dynamoose.Table("User", [User]);
					await callType.func(User.query({"email": {"eq": "john@john.com"}}).exec).bind(User.query({"email": {"eq": "john@john.com"}}))();
					expect(queryParams).toEqual({
						"TableName": "User",
						"ExpressionAttributeNames": {
							"#qha": "pk"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "john@john.com"}
						},
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should send correct request on query.exec using string if querying main key with range key using aliased names", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const User = dynamoose.model("User", {"pk": {"type": String, "alias": "email"}, "sk": {"type": String, "alias": "name", "rangeKey": true}});
					new dynamoose.Table("User", [User]);
					await callType.func(User.query("email").eq("john@john.com").where("name").eq("John").exec).bind(User.query("email").eq("john@john.com").where("name").eq("John"))();
					expect(queryParams).toEqual({
						"TableName": "User",
						"ExpressionAttributeNames": {
							"#qha": "pk",
							"#qra": "sk"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "john@john.com"},
							":qrv": {"S": "John"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
					});
				});

				it("Should send correct request on query.exec using object if querying main key with range key using aliased names", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const User = dynamoose.model("User", {"pk": {"type": String, "alias": "email"}, "sk": {"type": String, "alias": "name", "rangeKey": true}});
					new dynamoose.Table("User", [User]);
					await callType.func(User.query({"email": {"eq": "john@john.com"}, "name": {"eq": "John"}}).exec).bind(User.query({"email": {"eq": "john@john.com"}, "name": {"eq": "John"}}))();
					expect(queryParams).toEqual({
						"TableName": "User",
						"ExpressionAttributeNames": {
							"#qha": "pk",
							"#qra": "sk"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "john@john.com"},
							":qrv": {"S": "John"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
					});
				});

				it("Should send correct request on query.exec if querying main key with range key", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "rangeKey": true}, "age": Number});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("id").eq("HelloWorld").where("name").eq("Charlie").exec).bind(Model.query("id").eq("HelloWorld").where("name").eq("Charlie"))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"ExpressionAttributeNames": {
							"#qha": "id",
							"#qra": "name"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "HelloWorld"},
							":qrv": {"S": "Charlie"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
					});
				});

				it("Should send correct request on query.exec if querying main key with range key as less than comparison", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": String, "age": {"type": Number, "rangeKey": true}});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("id").eq("HelloWorld").where("age").lt(10).exec).bind(Model.query("id").eq("HelloWorld").where("age").lt(10))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"ExpressionAttributeNames": {
							"#qha": "id",
							"#qra": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "HelloWorld"},
							":qrv": {"N": "10"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra < :qrv"
					});
				});

				it("Should send correct request on query.exec using range key as less than comparison", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "index": {"type": "global", "rangeKey": "age"}}, "age": Number});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("name").eq("Charlie").where("age").lt(10).exec).bind(Model.query("name").eq("Charlie").where("age").lt(10))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#qra": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":qrv": {"N": "10"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra < :qrv"
					});
				});

				it("Should send correct request on query.exec using range key as between comparison", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "index": {"type": "global", "rangeKey": "age"}}, "age": Number});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("name").eq("Charlie").where("age").between(10, 20).exec).bind(Model.query("name").eq("Charlie").where("age").between(10, 20))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#qra": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":qrv_1": {"N": "10"},
							":qrv_2": {"N": "20"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra BETWEEN :qrv_1 AND :qrv_2"
					});
				});

				it("Should send correct request on query.exec using range key as exists comparison", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "index": {"type": "global", "rangeKey": "age"}}, "age": Number});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("name").eq("Charlie").where("age").exists().exec).bind(Model.query("name").eq("Charlie").where("age").exists())();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#a1": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"}
						},
						"KeyConditionExpression": "#qha = :qhv",
						"FilterExpression": "attribute_exists (#a1)"
					});
				});

				it("Should send correct request on query.exec using range key as contains comparison", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "index": {"type": "global", "rangeKey": "age"}}, "age": Number});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("name").eq("Charlie").where("age").contains(10).exec).bind(Model.query("name").eq("Charlie").where("age").contains(10))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#a1": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":v1": {"N": "10"}
						},
						"KeyConditionExpression": "#qha = :qhv",
						"FilterExpression": "contains (#a1, :v1)"
					});
				});

				it("Should send correct request on query.exec using range key as beginsWith comparison", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "index": {"type": "global", "rangeKey": "age"}}, "age": Number});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("name").eq("Charlie").where("age").beginsWith(10).exec).bind(Model.query("name").eq("Charlie").where("age").beginsWith(10))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#qra": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":qrv": {"N": "10"}
						},
						"KeyConditionExpression": "#qha = :qhv AND begins_with (#qra, :qrv)"
					});
				});

				it("Should send correct request with 10+ arguments", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "index": {"type": "global", "rangeKey": "color"}}, "color": String});
					new dynamoose.Table("Cat", [Model]);
					const functionToTest = Model.query().where("name").eq("Charlie")
						.where("color").eq("I")
						.where("color").eq("am")
						.where("color").eq("a")
						.where("color").eq("test")
						.where("color").eq("with")
						.where("color").eq("more")
						.where("color").eq("than")
						.where("color").eq("ten")
						.where("color").eq("arguments")
						.where("color").eq("in")
						.where("color").eq("query");
					await callType.func(functionToTest.exec).bind(functionToTest)();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#qra": "color",
							"#a2": "color",
							"#a3": "color",
							"#a4": "color",
							"#a5": "color",
							"#a6": "color",
							"#a7": "color",
							"#a8": "color",
							"#a9": "color",
							"#a10": "color",
							"#a11": "color"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":qrv": {"S": "I"},
							":v2": {"S": "am"},
							":v3": {"S": "a"},
							":v4": {"S": "test"},
							":v5": {"S": "with"},
							":v6": {"S": "more"},
							":v7": {"S": "than"},
							":v8": {"S": "ten"},
							":v9": {"S": "arguments"},
							":v10": {"S": "in"},
							":v11": {"S": "query"}
						},
						"FilterExpression": "#a2 = :v2 AND #a3 = :v3 AND #a4 = :v4 AND #a5 = :v5 AND #a6 = :v6 AND #a7 = :v7 AND #a8 = :v8 AND #a9 = :v9 AND #a10 = :v10 AND #a11 = :v11",
						"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
					});
				});

				it("Should send correct request on query.exec using array of indexes", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "index": [{"type": "global", "rangeKey": "age", "name": "NameAgeIndex"}, {"type": "global", "rangeKey": "breed", "name": "NameBreedIndex"}]}, "age": Number, "breed": String});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("name").eq("Charlie").where("age").gt(10).exec).bind(Model.query("name").eq("Charlie").where("age").gt(10))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "NameAgeIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#qra": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":qrv": {"N": "10"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra > :qrv"
					});

					await callType.func(Model.query("name").eq("Charlie").where("breed").eq("calico").exec).bind(Model.query("name").eq("Charlie").where("breed").eq("calico"))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "NameBreedIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#qra": "breed"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":qrv": {"S": "calico"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
					});
				});

				it("Should send correct request on query.exec using array of indexes and unknown range key", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": String, "name": {"type": String, "index": [{"type": "global", "name": "NameIndex"}, {"type": "global", "rangeKey": "age", "name": "NameAgeIndex"}]}, "age": Number, "breed": String});
					new dynamoose.Table("Cat", [Model]);
					await callType.func(Model.query("name").eq("Charlie").where("breed").eq("calico").exec).bind(Model.query("name").eq("Charlie").where("breed").eq("calico"))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "NameIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#a1": "breed"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":v1": {"S": "calico"}
						},
						"KeyConditionExpression": "#qha = :qhv",
						"FilterExpression": "#a1 = :v1"
					});
				});

				it("Should send correct request on query.exec for one object passed in", async () => {
					queryPromiseResolver = () => ({"Items": []});
					await callType.func(Model.query({"name": "Charlie"}).exec).bind(Model.query({"name": "Charlie"}))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"}
						},
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should send correct request on query.exec for one object passed in with multiple filters", async () => {
					queryPromiseResolver = () => ({"Items": []});
					await callType.func(Model.query({"id": {"le": 5}, "name": {"eq": "Charlie"}}).exec).bind(Model.query({"id": {"le": 5}, "name": {"eq": "Charlie"}}))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#a0": "id"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":v0": {"N": "5"}
						},
						"KeyConditionExpression": "#qha = :qhv",
						"FilterExpression": "#a0 <= :v0"
					});
				});

				it("Should send correct request on query.exec for one object passed in and multiple indexes but only one equals", async () => {
					Model = dynamoose.model("Cat", {"id": Number, "age": {"type": Number, "index": {"type": "global"}}, "name": {"type": String, "index": {"type": "global"}}});
					new dynamoose.Table("Cat", [Model]);
					queryPromiseResolver = () => ({"Items": []});
					await callType.func(Model.query({"age": {"le": 5}, "name": {"eq": "Charlie"}}).exec).bind(Model.query({"age": {"le": 5}, "name": {"eq": "Charlie"}}))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#a0": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":v0": {"N": "5"}
						},
						"KeyConditionExpression": "#qha = :qhv",
						"FilterExpression": "#a0 <= :v0"
					});
				});

				it("Should send correct request on query.exec for one object passed in and multiple indexes and multiple equals", async () => {
					Model = dynamoose.model("Cat", {"id": Number, "age": {"type": Number, "index": {"type": "global"}}, "name": {"type": String, "index": {"type": "global"}}});
					new dynamoose.Table("Cat", [Model]);
					queryPromiseResolver = () => ({"Items": []});
					await callType.func(Model.query({"age": {"eq": 5}, "name": {"eq": "Charlie"}}).exec).bind(Model.query({"age": {"eq": 5}, "name": {"eq": "Charlie"}}))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "ageGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "age",
							"#a1": "name"
						},
						"ExpressionAttributeValues": {
							":qhv": {"N": "5"},
							":v1": {"S": "Charlie"}
						},
						"KeyConditionExpression": "#qha = :qhv",
						"FilterExpression": "#a1 = :v1"
					});
				});

				it("Should send correct request on query.exec with filters", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const query = Model.query("name").eq("Charlie").filter("id").eq("test");
					await callType.func(query.exec).bind(query)();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"ExpressionAttributeNames": {
							"#qha": "id",
							"#a0": "name"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "test"},
							":v0": {"S": "Charlie"}
						},
						"FilterExpression": "#a0 = :v0",
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should send correct request on query.exec with multiple filters", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "age": Number, "breed": String});
					new dynamoose.Table("Cat", [Model]);
					const query = Model.query("name").eq("Charlie").filter("breed").eq("Cat").and().filter("age").gt(2);
					await callType.func(query.exec).bind(query)();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#a1": "breed",
							"#a2": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":v1": {"S": "Cat"},
							":v2": {"N": "2"}
						},
						"FilterExpression": "#a1 = :v1 AND #a2 > :v2",
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should send correct request on query.exec with filters and multiple values", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const query = Model.query("name").eq("Charlie").filter("id").between(1, 3);
					await callType.func(query.exec).bind(query)();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#a1": "id"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":v1_1": {"N": "1"},
							":v1_2": {"N": "3"}
						},
						"FilterExpression": "#a1 BETWEEN :v1_1 AND :v1_2",
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should not include - in filter expression", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const query = Model.query("name").eq("Charlie").filter("id").between(1, 3);
					await callType.func(query.exec).bind(query)();
					expect(queryParams.FilterExpression).not.toMatch("-");
				});

				it("Should send correct request on query.exec with query condition", async () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global", "rangeKey": "age"}}, "age": Number});
					new dynamoose.Table("Cat", [Model]);
					const query = Model.query("name").eq("Charlie").where("age").eq(10);
					await callType.func(query.exec).bind(query)();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name",
							"#qra": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie"},
							":qrv": {"N": "10"}
						},
						"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
					});
				});

				it("Should send correct request on query.exec for index with hash and range key but only querying hash key", async () => {
					Model = dynamoose.model("Cat", {"id": Number, "age": {"type": Number, "index": {"type": "global", "rangeKey": "name"}}, "name": String});
					new dynamoose.Table("Cat", [Model]);
					queryPromiseResolver = () => ({"Items": []});
					await callType.func(Model.query("age").eq(1).exec).bind(Model.query("age").eq(1))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "ageGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "age"
						},
						"ExpressionAttributeValues": {
							":qhv": {"N": "1"}
						},
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it("Should send correct request on query.exec when using nested groups with OR", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const query = Model.query({"name": "Charlie"}).and().where("favoriteNumber").le(18).parenthesis((a) => a.where("id").eq(1).or().where("id").eq(2));
					await callType.func(query.exec).bind(query)();
					expect(queryParams).toEqual({
						"ExpressionAttributeNames": {
							"#a1": "favoriteNumber",
							"#a2": "id",
							"#a3": "id",
							"#qha": "name"
						},
						"ExpressionAttributeValues": {
							":qhv": {
								"S": "Charlie"
							},
							":v1": {
								"N": "18"
							},
							":v2": {
								"N": "1"
							},
							":v3": {
								"N": "2"
							}
						},
						"FilterExpression": "#a1 <= :v1 AND (#a2 = :v2 OR #a3 = :v3)",
						"IndexName": "nameGlobalIndex",
						"KeyConditionExpression": "#qha = :qhv",
						"TableName": "Cat"
					});
				});

				it("Should send correct request on query.exec when using nested groups with AND", async () => {
					queryPromiseResolver = () => ({"Items": []});
					const query = Model.query({"name": "Charlie"}).and().where("favoriteNumber").le(18).parenthesis((a) => a.where("id").eq(1).and().where("id").eq(2));
					await callType.func(query.exec).bind(query)();
					expect(queryParams).toEqual({
						"ExpressionAttributeNames": {
							"#a1": "favoriteNumber",
							"#a2": "id",
							"#a3": "id",
							"#qha": "name"
						},
						"ExpressionAttributeValues": {
							":qhv": {
								"S": "Charlie"
							},
							":v1": {
								"N": "18"
							},
							":v2": {
								"N": "1"
							},
							":v3": {
								"N": "2"
							}
						},
						"FilterExpression": "#a1 <= :v1 AND (#a2 = :v2 AND #a3 = :v3)",
						"IndexName": "nameGlobalIndex",
						"KeyConditionExpression": "#qha = :qhv",
						"TableName": "Cat"
					});
				});

				it("Should send correct request on query.exec if we have a set setting for property", async () => {
					Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}, "set": (val) => val + " Test"}, "favoriteNumber": Number});
					new dynamoose.Table("Cat", [Model]);

					queryPromiseResolver = () => ({"Items": []});
					await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
					expect(queryParams).toEqual({
						"TableName": "Cat",
						"IndexName": "nameGlobalIndex",
						"ExpressionAttributeNames": {
							"#qha": "name"
						},
						"ExpressionAttributeValues": {
							":qhv": {"S": "Charlie Test"}
						},
						"KeyConditionExpression": "#qha = :qhv"
					});
				});

				it.skip("Should throw an error when passing in incorrect type in key", async () => {
					queryPromiseResolver = () => ({"Items": []});
					expect(callType.func(Model.query("name").eq(5).exec).bind(Model.query("name").eq(5))()).rejects.toEqual(new CustomError.InvalidType("test"));
				});

				it("Should return correct result with get function for attribute", async () => {
					Model = dynamoose.model("Cat", new dynamoose.Schema({"id": Number, "name": {"type": String, "index": {"type": "global"}, "get": (val) => `${val}-get`}}));
					new dynamoose.Table("Cat", [Model]);
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}]});
					expect((await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).map((item) => ({...item}))).toEqual([{"id": 1, "name": "Charlie-get"}]);
				});

				it("Should return correct result with async get function for attribute", async () => {
					Model = dynamoose.model("Cat", new dynamoose.Schema({"id": Number, "name": {"type": String, "index": {"type": "global"}, "get": async (val) => `${val}-get`}}));
					new dynamoose.Table("Cat", [Model]);
					queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}]});
					expect((await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).map((item) => ({...item}))).toEqual([{"id": 1, "name": "Charlie-get"}]);
				});

				describe("Populate", () => {
					it("Should have populate function on response", async () => {
						queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}]});
						const response = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
						expect(response.populate).toBeInstanceOf(Function);
					});

					it("Should populate when calling populate function", async () => {
						Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "parent": dynamoose.type.THIS});
						new dynamoose.Table("Cat", [Model]);
						dynamoose.aws.ddb.set({
							"getItem": () => {
								return {"Item": {"id": {"N": "2"}, "name": {"S": "Bob"}}};
							},
							"query": () => {
								return {"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "parent": {"N": "2"}}]};
							}
						});
						const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
						expect(result.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": 2
						}]);
						const populatedResult = await result.populate();
						expect(populatedResult.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": {
								"id": 2,
								"name": "Bob"
							}
						}]);
					});

					it("Should populate when calling populate function with different model", async () => {
						const Model2 = dynamoose.model("Dog", {"id": Number, "name": String});
						new dynamoose.Table("Dog", [Model2]);
						Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "parent": Model2});
						new dynamoose.Table("Cat", [Model]);
						dynamoose.aws.ddb.set({
							"getItem": () => {
								return {"Item": {"id": {"N": "2"}, "name": {"S": "Bob"}}};
							},
							"query": () => {
								return {"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "parent": {"N": "2"}}]};
							}
						});
						const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
						expect(result.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": 2
						}]);
						const populatedResult = await result.populate();
						expect(populatedResult.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": {
								"id": 2,
								"name": "Bob"
							}
						}]);
					});

					it("Should populate when calling populate function with array of different models", async () => {
						const Model2 = dynamoose.model("Dog", {"id": Number, "name": String});
						new dynamoose.Table("Dog", [Model2]);
						Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "parent": {"type": Array, "schema": [Model2]}});
						new dynamoose.Table("Cat", [Model]);
						dynamoose.aws.ddb.set({
							"getItem": () => {
								return {"Item": {"id": {"N": "2"}, "name": {"S": "Bob"}}};
							},
							"query": () => {
								return {"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "parent": {"L": [{"N": "2"}]}}]};
							}
						});
						const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
						expect(result.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": [2]
						}]);
						const populatedResult = await result.populate();
						expect(populatedResult.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": [{
								"id": 2,
								"name": "Bob"
							}]
						}]);
					});

					it("Should populate when calling populate function with array of different models with multiple items", async () => {
						const Model2 = dynamoose.model("Dog", {"id": Number, "name": String});
						new dynamoose.Table("Dog", [Model2]);
						Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "parent": {"type": Array, "schema": [Model2]}});
						new dynamoose.Table("Cat", [Model]);
						dynamoose.aws.ddb.set({
							"getItem": (params) => {
								return params.Key.id.N === "2" ? {"Item": {"id": {"N": "2"}, "name": {"S": "Bob"}}} : {"Item": {"id": {"N": "3"}, "name": {"S": "Tim"}}};
							},
							"query": () => {
								return {"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "parent": {"L": [{"N": "2"}, {"N": "3"}]}}]};
							}
						});
						const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
						expect(result.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": [2, 3]
						}]);
						const populatedResult = await result.populate();
						expect(populatedResult.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": [{
								"id": 2,
								"name": "Bob"
							}, {
								"id": 3,
								"name": "Tim"
							}]
						}]);
					});

					it("Should populate when calling populate function with set of different models", async () => {
						const Model2 = dynamoose.model("Dog", {"id": Number, "name": String});
						new dynamoose.Table("Dog", [Model2]);
						Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "parent": {"type": Set, "schema": [Model2]}});
						new dynamoose.Table("Cat", [Model]);
						dynamoose.aws.ddb.set({
							"getItem": () => {
								return {"Item": {"id": {"N": "2"}, "name": {"S": "Bob"}}};
							},
							"query": () => {
								return {"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "parent": {"NS": ["2"]}}]};
							}
						});
						const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
						expect(Object.keys(result[0].toJSON())).toEqual(["id", "name", "parent"]);
						expect(result[0].toJSON().id).toEqual(1);
						expect(result[0].toJSON().name).toEqual("Charlie");
						expect([...result[0].parent]).toEqual([2]);

						const populatedResult = await result.populate();
						expect(Object.keys(populatedResult[0].toJSON())).toEqual(["id", "name", "parent"]);
						expect(populatedResult[0].toJSON().id).toEqual(1);
						expect(populatedResult[0].toJSON().name).toEqual("Charlie");
						expect(populatedResult[0].parent.length).toEqual(1);
						expect([...populatedResult[0].parent][0].toJSON()).toEqual({"id": 2, "name": "Bob"});
					});

					it("Should populate when calling populate function with set of different models with multiple items", async () => {
						const Model2 = dynamoose.model("Dog", {"id": Number, "name": String});
						new dynamoose.Table("Dog", [Model2]);
						Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "parent": {"type": Set, "schema": [Model2]}});
						new dynamoose.Table("Cat", [Model]);
						dynamoose.aws.ddb.set({
							"getItem": (params) => {
								return params.Key.id.N === "2" ? {"Item": {"id": {"N": "2"}, "name": {"S": "Bob"}}} : {"Item": {"id": {"N": "3"}, "name": {"S": "Tim"}}};
							},
							"query": () => {
								return {"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "parent": {"NS": ["2", "3"]}}]};
							}
						});
						const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
						expect(Object.keys(result[0].toJSON())).toEqual(["id", "name", "parent"]);
						expect(result[0].toJSON().id).toEqual(1);
						expect(result[0].toJSON().name).toEqual("Charlie");
						expect([...result[0].parent]).toEqual([2, 3]);

						const populatedResult = await result.populate();
						expect(Object.keys(populatedResult[0].toJSON())).toEqual(["id", "name", "parent"]);
						expect(populatedResult[0].toJSON().id).toEqual(1);
						expect(populatedResult[0].toJSON().name).toEqual("Charlie");
						expect(populatedResult[0].parent.length).toEqual(2);
						expect([...populatedResult[0].parent][0].toJSON()).toEqual({"id": 2, "name": "Bob"});
						expect([...populatedResult[0].parent][1].toJSON()).toEqual({"id": 3, "name": "Tim"});
					});

					it("Should autopopulate if model settings have populate set", async () => {
						Model = dynamoose.model("Cat", {"id": Number, "name": {"type": String, "index": {"type": "global"}}, "parent": dynamoose.type.THIS});
						new dynamoose.Table("Cat", [Model], {"populate": "*"});
						dynamoose.aws.ddb.set({
							"getItem": () => {
								return {"Item": {"id": {"N": "2"}, "name": {"S": "Bob"}}};
							},
							"query": () => {
								return {"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}, "parent": {"N": "2"}}]};
							}
						});
						const result = await callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))();
						expect(result.toJSON()).toEqual([{
							"id": 1,
							"name": "Charlie",
							"parent": {
								"id": 2,
								"name": "Bob"
							}
						}]);
					});
				});

				it("Should throw error if no indexes exist on model", () => {
					queryPromiseResolver = () => ({"Items": []});
					Model = dynamoose.model("Cat", new dynamoose.Schema({"id": Number, "name": String}));
					new dynamoose.Table("Cat", [Model]);

					return expect(callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).rejects.toEqual(new CustomError.InvalidParameter("Index can't be found for query."));
				});

				it("Should throw error if not querying index hash key", async () => {
					Model = dynamoose.model("Cat", {"id": Number, "age": {"type": Number, "index": {"type": "global", "rangeKey": "name"}}, "name": String});
					new dynamoose.Table("Cat", [Model]);
					queryPromiseResolver = () => ({"Items": []});
					return expect(callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).rejects.toEqual(new CustomError.InvalidParameter("Index can't be found for query."));
				});

				it("Should throw error from AWS", () => {
					queryPromiseResolver = () => {
						throw {"error": "Error"};
					};

					return expect(callType.func(Model.query("name").eq("Charlie").exec).bind(Model.query("name").eq("Charlie"))()).rejects.toEqual({"error": "Error"});
				});
			});
		});
	});

	describe("query.and", () => {
		it("Should be a function", () => {
			expect(Model.query().and).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().and()).toBeInstanceOf(Query);
		});

		it("Should return same object as Model.query()", () => {
			expect(Model.query().and()).toEqual(Model.query());
		});
	});

	describe("query.not", () => {
		it("Should be a function", () => {
			expect(Model.query().not).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().not()).toBeInstanceOf(Query);
		});

		it("Should set correct property", () => {
			expect(Model.query().getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending.not).toEqual(undefined);
			expect(Model.query().not().getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending.not).toEqual(true);
			expect(Model.query().not().not().getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending.not).toEqual(false);
		});
	});

	describe("query.where", () => {
		it("Should be a function", () => {
			expect(Model.query().where).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().where()).toBeInstanceOf(Query);
		});

		it("Should not be an alias of query.filter", () => {
			expect(Model.query().where).not.toEqual(Model.query().filter);
		});

		it("Should set correct property", () => {
			expect(Model.query().getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
			expect(Model.query().where("id").getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({"key": "id"});
			expect(Model.query().where("id").where("name").getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({"key": "name"});
		});
	});

	describe("query.filter", () => {
		it("Should be a function", () => {
			expect(Model.query().filter).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().filter()).toBeInstanceOf(Query);
		});

		it("Should set correct property", () => {
			expect(Model.query().getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
			expect(Model.query().filter("id").getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({"key": "id"});
			expect(Model.query().filter("id").filter("name").getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({"key": "name"});
		});
	});

	describe("query.eq", () => {
		it("Should be a function", () => {
			expect(Model.query().eq).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().eq()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").eq("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "EQ", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should set correct settings on the query object with not()", () => {
			const query = Model.query().filter("id").not().eq("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "NE", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").eq(5).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"N": "5"}
				},
				"FilterExpression": "#a1 = :v1",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});

		it("Should send correct request with not()", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").not().eq(5).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"N": "5"}
				},
				"FilterExpression": "#a1 <> :v1",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});

		describe("Using index of table", () => {
			let LSIModel;

			beforeEach(() => {
				queryPromiseResolver = () => ({"Items": []});
				LSIModel = dynamoose.model("Cat", {
					"id": {
						"type": Number,
						"hashKey": true,
						"index": {
							"name": "myGSI",
							"rangeKey": "favoriteColor",
							"type": "global"
						}
					},
					"name": {
						"type": String,
						"rangeKey": true
					},
					"favoriteNumber": {
						"type": Number,
						"index": {
							"name": "myLSI",
							"type": "local"
						}
					},
					"favoriteColor": String,
					"favoriteShape": String
				});
				new dynamoose.Table("Cat", [LSIModel]);
			});

			it("Should send correct request with only hash key", async () => {
				await LSIModel.query("id").eq(7).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"ExpressionAttributeNames": {
						"#qha": "id"
					},
					"ExpressionAttributeValues": {
						":qhv": {"N": "7"}
					},
					"KeyConditionExpression": "#qha = :qhv"
				});
			});

			it("Should send correct request with hash+range key", async () => {
				await LSIModel.query("id").eq(7).where("name").eq("Charlie").exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"ExpressionAttributeNames": {
						"#qha": "id",
						"#qra": "name"
					},
					"ExpressionAttributeValues": {
						":qhv": {"N": "7"},
						":qrv": {"S": "Charlie"}
					},
					"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
				});
			});

			it("Should send correct request with LSI and EQ on rangeKey", async () => {
				await LSIModel.query("id").eq(7).where("favoriteNumber").eq(2).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"IndexName": "myLSI",
					"ExpressionAttributeNames": {
						"#qha": "id",
						"#qra": "favoriteNumber"
					},
					"ExpressionAttributeValues": {
						":qhv": {"N": "7"},
						":qrv": {"N": "2"}
					},
					"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
				});
			});

			it("Should send correct request with LSI and GE on rangeKey", async () => {
				await LSIModel.query("id").eq(7).where("favoriteNumber").ge(2).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"IndexName": "myLSI",
					"ExpressionAttributeNames": {
						"#qha": "id",
						"#qra": "favoriteNumber"
					},
					"ExpressionAttributeValues": {
						":qhv": {"N": "7"},
						":qrv": {"N": "2"}
					},
					"KeyConditionExpression": "#qha = :qhv AND #qra >= :qrv"
				});
			});

			it("Should send correct request with GSI", async () => {
				await LSIModel.query("id").eq(7).where("favoriteColor").eq("red").exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"IndexName": "myGSI",
					"ExpressionAttributeNames": {
						"#qha": "id",
						"#qra": "favoriteColor"
					},
					"ExpressionAttributeValues": {
						":qhv": {"N": "7"},
						":qrv": {"S": "red"}
					},
					"KeyConditionExpression": "#qha = :qhv AND #qra = :qrv"
				});
			});

			it("Should send correct request with hash key and filter", async () => {
				await LSIModel.query("id").eq(7).filter("favoriteShape").eq("square").exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"ExpressionAttributeNames": {
						"#qha": "id",
						"#a1": "favoriteShape"
					},
					"ExpressionAttributeValues": {
						":qhv": {"N": "7"},
						":v1": {"S": "square"}
					},
					"FilterExpression": "#a1 = :v1",
					"KeyConditionExpression": "#qha = :qhv"
				});
			});
		});
	});

	describe("query.exists", () => {
		it("Should be a function", () => {
			expect(Model.query().exists).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().exists()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").exists("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "EXISTS", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should set correct settings on the query object with not()", () => {
			const query = Model.query().filter("id").not().exists("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "NOT_EXISTS", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").exists().exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"}
				},
				"FilterExpression": "attribute_exists (#a1)",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});

		it("Should send correct request with not()", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").not().exists().exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"}
				},
				"FilterExpression": "attribute_not_exists (#a1)",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});
	});

	describe("query.lt", () => {
		it("Should be a function", () => {
			expect(Model.query().lt).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().lt()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").lt("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "LT", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should set correct settings on the query object with not()", () => {
			const query = Model.query().filter("id").not().lt("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "GE", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").lt(5).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"N": "5"}
				},
				"FilterExpression": "#a1 < :v1",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});
	});

	describe("query.le", () => {
		it("Should be a function", () => {
			expect(Model.query().le).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().le()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").le("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "LE", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should set correct settings on the query object with not()", () => {
			const query = Model.query().filter("id").not().le("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "GT", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").le(5).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"N": "5"}
				},
				"FilterExpression": "#a1 <= :v1",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});
	});

	describe("query.gt", () => {
		it("Should be a function", () => {
			expect(Model.query().gt).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().gt()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").gt("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "GT", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should set correct settings on the query object with not()", () => {
			const query = Model.query().filter("id").not().gt("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "LE", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").gt(5).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"N": "5"}
				},
				"FilterExpression": "#a1 > :v1",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});
	});

	describe("query.ge", () => {
		it("Should be a function", () => {
			expect(Model.query().ge).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().ge()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").ge("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "GE", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should set correct settings on the query object with not()", () => {
			const query = Model.query().filter("id").not().ge("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "LT", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").ge(5).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"N": "5"}
				},
				"FilterExpression": "#a1 >= :v1",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});
	});

	describe("query.beginsWith", () => {
		it("Should be a function", () => {
			expect(Model.query().beginsWith).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().beginsWith()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").beginsWith("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "BEGINS_WITH", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should throw error with not()", () => {
			const query = () => Model.query().filter("id").not().beginsWith("test");
			expect(query).toThrow("BEGINS_WITH can not follow not()");
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").beginsWith("test").exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"S": "test"}
				},
				"FilterExpression": "begins_with (#a1, :v1)",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});
	});

	describe("query.contains", () => {
		it("Should be a function", () => {
			expect(Model.query().contains).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().contains()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").contains("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "CONTAINS", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should set correct settings on the query object with not()", () => {
			const query = Model.query().filter("id").not().contains("test");
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "NOT_CONTAINS", "value": "test"}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").contains(5).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"N": "5"}
				},
				"FilterExpression": "contains (#a1, :v1)",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});

		it("Should send correct request with not()", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").not().contains(5).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1": {"N": "5"}
				},
				"FilterExpression": "NOT contains (#a1, :v1)",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});
	});

	describe("query.in", () => {
		it("Should be a function", () => {
			expect(Model.query().in).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().in()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").in(["test", "other"]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "IN", "value": ["test", "other"]}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should throw error with not()", () => {
			const query = () => Model.query().filter("id").not().in(["test", "other"]);
			expect(query).toThrow("IN can not follow not()");
		});

		it("Should send correct request", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").in([10, 20]).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1_1": {"N": "10"},
					":v1_2": {"N": "20"}
				},
				"FilterExpression": "#a1 IN (:v1_1, :v1_2)",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});

		it("Should send correct request for many values", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").filter("age").in([10, 20, 30, 40]).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"IndexName": "nameGlobalIndex",
				"ExpressionAttributeNames": {
					"#qha": "name",
					"#a1": "age"
				},
				"ExpressionAttributeValues": {
					":qhv": {"S": "Charlie"},
					":v1_1": {"N": "10"},
					":v1_2": {"N": "20"},
					":v1_3": {"N": "30"},
					":v1_4": {"N": "40"}
				},
				"FilterExpression": "#a1 IN (:v1_1, :v1_2, :v1_3, :v1_4)",
				"KeyConditionExpression": "#qha = :qhv"
			});
		});
	});

	describe("query.between", () => {
		it("Should be a function", () => {
			expect(Model.query().between).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().between()).toBeInstanceOf(Query);
		});

		it("Should set correct settings on the query object", () => {
			const query = Model.query().filter("id").between(1, 2);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.conditions).toEqual([{"id": {"type": "BETWEEN", "value": [1, 2]}}]);
			expect(query.getInternalProperties(internalProperties).settings.condition.getInternalProperties(internalProperties).settings.pending).toEqual({});
		});

		it("Should throw error with not()", () => {
			const query = () => Model.query().filter("id").not().between(1, 2);
			expect(query).toThrow("BETWEEN can not follow not()");
		});
	});

	describe("query.limit", () => {
		it("Should be a function", () => {
			expect(Model.query().limit).toBeInstanceOf(Function);
		});

		it("Should set correct setting on query instance", () => {
			const query = Model.query().limit(5);
			expect(query.getInternalProperties(internalProperties).settings.limit).toEqual(5);
		});

		it("Should send correct request on query.exec", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").limit(5).exec();
			expect(queryParams.Limit).toEqual(5);
		});
	});

	describe("query.startAt", () => {
		it("Should be a function", () => {
			expect(Model.query().startAt).toBeInstanceOf(Function);
		});

		it("Should set correct setting on query instance", () => {
			const query = Model.query().startAt({"id": 5});
			expect(query.getInternalProperties(internalProperties).settings.startAt).toEqual({"id": 5});
		});

		it("Should send correct request on query.exec", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").startAt({"id": 5}).exec();
			expect(queryParams.ExclusiveStartKey).toEqual({"id": {"N": "5"}});
		});

		it("Should set correct setting on query instance if passing in DynamoDB object", () => {
			const query = Model.query().startAt({"id": {"N": "5"}});
			expect(query.getInternalProperties(internalProperties).settings.startAt).toEqual({"id": {"N": "5"}});
		});

		it("Should send correct request on query.exec if passing in DynamoDB object", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").startAt({"id": {"N": "5"}}).exec();
			expect(queryParams.ExclusiveStartKey).toEqual({"id": {"N": "5"}});
		});
	});

	describe("query.attributes", () => {
		it("Should be a function", () => {
			expect(Model.query().attributes).toBeInstanceOf(Function);
		});

		it("Should set correct setting on query instance", () => {
			const query = Model.query().attributes(["id"]);
			expect(query.getInternalProperties(internalProperties).settings.attributes).toEqual(["id"]);
		});

		it("Should send correct request on query.exec", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").attributes(["id"]).exec();
			expect(queryParams.ProjectionExpression).toEqual("#a1");
			expect(queryParams.ExpressionAttributeNames).toEqual({"#a1": "id", "#qha": "name"});
		});

		it("Should send correct request on query.exec with multiple attributes", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").attributes(["id", "name"]).exec();
			expect(queryParams.ProjectionExpression).toEqual("#a1, #qha");
			expect(queryParams.ExpressionAttributeNames).toEqual({"#a1": "id", "#qha": "name"});
		});

		it("Should send correct request on query.exec with multiple attributes and one filter", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").attributes(["id", "name", "favoriteNumber"]).exec();
			expect(queryParams.ProjectionExpression).toEqual("#a1, #a2, #qha");
			expect(queryParams.ExpressionAttributeNames).toEqual({"#a1": "id", "#a2": "favoriteNumber", "#qha": "name"});
		});

		it("Should send correct request on scan.exec with multiple attributes and two filters", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").where("favoriteNumber").eq(1).attributes(["id", "name", "favoriteNumber"]).exec();
			expect(queryParams.ProjectionExpression).toEqual("#a1, #a2, #qha");
			expect(queryParams.ExpressionAttributeNames).toEqual({"#a1": "favoriteNumber", "#a2": "id", "#qha": "name"});
		});
	});

	describe("query.parallel", () => {
		it("Should not be a function", () => {
			expect(Model.query().parallel).not.toBeInstanceOf(Function);
		});

		it("Should not exist", () => {
			expect(Model.query().parallel).not.toBeDefined();
		});
	});

	describe("query.count", () => {
		it("Should be a function", () => {
			expect(Model.query().count).toBeInstanceOf(Function);
		});

		it("Should set correct setting on query instance", () => {
			const query = Model.query().count();
			expect(query.getInternalProperties(internalProperties).settings.count).toEqual(true);
		});

		it("Should send correct request on query.exec", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").count().exec();
			expect(queryParams.Select).toEqual("COUNT");
		});

		it("Should return correct result on query.exec", async () => {
			queryPromiseResolver = () => ({"Items": [{"id": {"N": "1"}, "name": {"S": "Charlie"}}], "Count": 1, "QueriedCount": 1, "LastEvaluatedKey": {"id": {"N": "5"}}});
			const result = await Model.query("name").eq("Charlie").count().exec();
			expect(result).toEqual({"count": 1, "queriedCount": 1});
		});
	});

	describe("query.consistent", () => {
		it("Should be a function", () => {
			expect(Model.query().consistent).toBeInstanceOf(Function);
		});

		it("Should set correct setting on query instance", () => {
			const query = Model.query().consistent();
			expect(query.getInternalProperties(internalProperties).settings.consistent).toEqual(true);
		});

		it("Should send correct request on query.exec", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").consistent().exec();
			expect(queryParams.ConsistentRead).toEqual(true);
		});
	});

	describe("query.using", () => {
		it("Should be a function", () => {
			expect(Model.query().using).toBeInstanceOf(Function);
		});

		it("Should set correct setting on query instance", () => {
			const query = Model.query().using("customIndex");
			expect(query.getInternalProperties(internalProperties).settings.index).toEqual("customIndex");
		});

		it("Should send correct request on query.exec", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").using("customIndex").exec();
			expect(queryParams.IndexName).toEqual("customIndex");
		});
	});

	describe("query.sort", () => {
		it("Should be a function", () => {
			expect(Model.query().sort).toBeInstanceOf(Function);
		});

		it("Should set correct setting on query instance for nothing", () => {
			const query = Model.query();
			expect(query.getInternalProperties(internalProperties).settings.sort).not.toBeDefined();
		});

		it("Should set correct setting on query instance for ascending", () => {
			const query = Model.query().sort("ascending");
			expect(query.getInternalProperties(internalProperties).settings.sort).toEqual("ascending");
		});

		it("Should set correct setting on query instance for descending", () => {
			const query = Model.query().sort("descending");
			expect(query.getInternalProperties(internalProperties).settings.sort).toEqual("descending");
		});

		it("Should send correct request on query.exec for nothing", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").exec();
			expect(queryParams.ScanIndexForward).not.toBeDefined();
		});

		it("Should send correct request on query.exec for ascending", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").sort("ascending").exec();
			expect(queryParams.ScanIndexForward).not.toBeDefined();
		});

		it("Should send correct request on query.exec for descending", async () => {
			queryPromiseResolver = () => ({"Items": []});
			await Model.query("name").eq("Charlie").sort("descending").exec();
			expect(queryParams.ScanIndexForward).toEqual(false);
		});
	});

	describe("query.all", () => {
		it("Should be a function", () => {
			expect(Model.query().all).toBeInstanceOf(Function);
		});

		it("Should return an instance of query", () => {
			expect(Model.query().all()).toBeInstanceOf(Query);
		});

		it("Should set correct default options", () => {
			expect(Model.query().all().getInternalProperties(internalProperties).settings.all).toEqual({"delay": 0, "max": 0});
		});

		it("Should set correct option for delay", () => {
			expect(Model.query().all(5).getInternalProperties(internalProperties).settings.all).toEqual({"delay": 5, "max": 0});
		});

		it("Should set correct option for max", () => {
			expect(Model.query().all(0, 5).getInternalProperties(internalProperties).settings.all).toEqual({"delay": 0, "max": 5});
		});

		it("Should handle delay correctly on query.exec", async () => {
			queryPromiseResolver = async () => ({"Items": [], "LastEvaluatedKey": {"id": {"S": "test"}}});

			const start = Date.now();
			await Model.query("name").eq("Charlie").all(10, 2).exec();
			const end = Date.now();
			expect(end - start).toBeGreaterThan(19);
		});

		it("Should send correct result on query.exec", async () => {
			let count = 0;
			queryPromiseResolver = async () => {
				const obj = {"Items": [{"id": ++count}], "Count": 1, "QueriedCount": 2};
				if (count < 2) {
					obj["LastEvaluatedKey"] = {"id": {"N": `${count}`}};
				}
				return obj;
			};

			const result = await Model.query("name").eq("Charlie").all().exec();
			expect(result.map((item) => ({...item}))).toEqual([{"id": 1}, {"id": 2}]);
			expect(result.count).toEqual(2);
			expect(result.queriedCount).toEqual(4);
			expect(result.lastKey).not.toBeDefined();
		});
	});

	describe("Raw conditions", () => {
		let RangeModel;
		beforeEach(() => {
			queryPromiseResolver = () => ({"Items": []});
			RangeModel = dynamoose.model("Dog", {
				"id": {"type": Number, "hashKey": true},
				"name": {"type": String, "rangeKey": true},
				"age": {"type": Number, "index": {"name": "ageLSI", "type": "local"}},
				"owner": {"type": String, "index": {"name": "ownerGSI", "type": "global", "rangeKey": "age"}},
				"color": String
			});
			new dynamoose.Table("Dog", [RangeModel]);
		});
		const raw = (expression, names, values, key = "FilterExpression") => new dynamoose.Condition({[key]: expression, "ExpressionAttributeNames": names, "ExpressionAttributeValues": values});

		["FilterExpression", "ConditionExpression"].forEach((key) => {
			it(`Should move the hash key condition of a raw ${key} to the KeyConditionExpression`, async () => {
				await Model.query(raw("#id = :id", {"#id": "id"}, {":id": 1}, key)).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"KeyConditionExpression": "#id = :id",
					"ExpressionAttributeNames": {"#id": "id"},
					"ExpressionAttributeValues": {":id": {"N": "1"}}
				});
			});
		});

		it("Should keep the other conditions in the FilterExpression", async () => {
			await Model.query(raw("#id = :id AND #fn > :fn", {"#id": "id", "#fn": "favoriteNumber"}, {":id": 1, ":fn": 5})).exec();
			expect(queryParams).toEqual({
				"TableName": "Cat",
				"KeyConditionExpression": "#id = :id",
				"FilterExpression": "#fn > :fn",
				"ExpressionAttributeNames": {"#id": "id", "#fn": "favoriteNumber"},
				"ExpressionAttributeValues": {":id": {"N": "1"}, ":fn": {"N": "5"}}
			});
		});

		it("Should use the global index whose hash key the raw condition sets", async () => {
			await Model.query(raw("#n = :n", {"#n": "name"}, {":n": "Charlie"})).exec();
			expect(queryParams.IndexName).toEqual("nameGlobalIndex");
			expect(queryParams.KeyConditionExpression).toEqual("#n = :n");
			expect(queryParams.FilterExpression).toBeUndefined();
		});

		it("Should move a BETWEEN range key condition, with the hash key first", async () => {
			await RangeModel.query(raw("#name BETWEEN :a AND :b AND #id = :id", {"#id": "id", "#name": "name"}, {":id": 1, ":a": "a", ":b": "m"})).exec();
			expect(queryParams.KeyConditionExpression).toEqual("#id = :id AND #name BETWEEN :a AND :b");
			expect(queryParams.FilterExpression).toBeUndefined();
			expect(queryParams.IndexName).toBeUndefined();
		});

		it("Should move a begins_with range key condition", async () => {
			await RangeModel.query(raw("begins_with(#name, :p) and #id = :id and #c = :c", {"#id": "id", "#name": "name", "#c": "color"}, {":id": 1, ":p": "Ch", ":c": "red"})).exec();
			expect(queryParams.KeyConditionExpression).toEqual("#id = :id AND begins_with(#name, :p)");
			expect(queryParams.FilterExpression).toEqual("#c = :c");
		});

		it("Should pick the index with the longest range key match", async () => {
			await RangeModel.query(raw("#id = :id AND #age >= :age", {"#id": "id", "#age": "age"}, {":id": 1, ":age": 3})).exec();
			expect(queryParams.IndexName).toEqual("ageLSI");
			expect(queryParams.KeyConditionExpression).toEqual("#id = :id AND #age >= :age");
			expect(queryParams.FilterExpression).toBeUndefined();
		});

		it("Should use the index passed to using", async () => {
			await RangeModel.query(raw("#o = :o AND #age < :age AND #c = :c", {"#o": "owner", "#age": "age", "#c": "color"}, {":o": "Tim", ":age": 9, ":c": "red"})).using("ownerGSI").exec();
			expect(queryParams.IndexName).toEqual("ownerGSI");
			expect(queryParams.KeyConditionExpression).toEqual("#o = :o AND #age < :age");
			expect(queryParams.FilterExpression).toEqual("#c = :c");
		});

		it("Should keep a parenthesized group in the FilterExpression", async () => {
			await Model.query(raw("(#id = :id) AND (#fn = :a OR #fn = :b)", {"#id": "id", "#fn": "favoriteNumber"}, {":id": 1, ":a": 1, ":b": 2})).exec();
			expect(queryParams.KeyConditionExpression).toEqual("#id = :id");
			expect(queryParams.FilterExpression).toEqual("(#fn = :a OR #fn = :b)");
		});

		it("Should throw for a second condition on a key attribute", async () => {
			await expect(RangeModel.query(raw("#id = :id AND #name >= :a AND #name <= :b", {"#id": "id", "#name": "name"}, {":id": 1, ":a": "a", ":b": "m"})).exec()).rejects.toEqual(new CustomError.InvalidParameter("A query can have only one condition on the key attribute \"name\", but the raw condition has \"#name <= :b\" as well. Combine them, for example with BETWEEN."));
		});

		it("Should accept attribute names without placeholders", async () => {
			await Model.query(new dynamoose.Condition({"FilterExpression": "id = :id AND #fn > :fn", "ExpressionAttributeNames": {"#fn": "favoriteNumber"}, "ExpressionAttributeValues": {":id": 1, ":fn": 5}})).exec();
			expect(queryParams.KeyConditionExpression).toEqual("id = :id");
			expect(queryParams.FilterExpression).toEqual("#fn > :fn");
		});

		it("Should not move a hash key condition that isn't an equality", async () => {
			await expect(Model.query(raw("#id > :id", {"#id": "id"}, {":id": 1})).exec()).rejects.toEqual(new CustomError.InvalidParameter("Index can't be found for query."));
		});

		it("Should not split a parenthesized expression joined with OR", async () => {
			await expect(Model.query(raw("(#id = :id) OR (#fn = :fn)", {"#id": "id", "#fn": "favoriteNumber"}, {":id": 1, ":fn": 5})).exec()).rejects.toEqual(new CustomError.InvalidParameter("Index can't be found for query."));
		});

		it("Should move a key condition that comes after a parenthesized group", async () => {
			await Model.query(raw("(#fn = :a OR #fn = :b) AND #id = :id", {"#id": "id", "#fn": "favoriteNumber"}, {":id": 1, ":a": 1, ":b": 2})).exec();
			expect(queryParams.KeyConditionExpression).toEqual("#id = :id");
			expect(queryParams.FilterExpression).toEqual("(#fn = :a OR #fn = :b)");
		});

		it("Should accept a raw condition without attribute name placeholders", async () => {
			await Model.query(raw("id = :id", {}, {":id": 1})).exec();
			expect(queryParams).toEqual({"TableName": "Cat", "KeyConditionExpression": "id = :id", "ExpressionAttributeValues": {":id": {"N": "1"}}});
		});

		it("Should leave a part whose placeholder isn't in ExpressionAttributeNames in the FilterExpression", async () => {
			await Model.query(raw("#id = :id AND #missing = :m", {"#id": "id"}, {":id": 1, ":m": 2})).exec();
			expect(queryParams.KeyConditionExpression).toEqual("#id = :id");
			expect(queryParams.FilterExpression).toEqual("#missing = :m");
		});

		it("Should not split an expression joined with OR", async () => {
			await expect(Model.query(raw("#id = :id OR #fn = :fn", {"#id": "id", "#fn": "favoriteNumber"}, {":id": 1, ":fn": 5})).exec()).rejects.toEqual(new CustomError.InvalidParameter("Index can't be found for query."));
		});

		it("Should not change the scan request for a raw condition", async () => {
			const request = await Model.scan(raw("#id = :id", {"#id": "id"}, {":id": 1})).getRequest();
			expect(request).toEqual({"TableName": "Cat", "FilterExpression": "#id = :id", "ExpressionAttributeNames": {"#id": "id"}, "ExpressionAttributeValues": {":id": {"N": "1"}}});
		});

		describe("In a group", () => {
			it("Should keep a raw condition in parenthesis() in the FilterExpression", async () => {
				await Model.query(new dynamoose.Condition().where("id").eq(1).parenthesis(raw("size (#fn) <> :size", {"#fn": "favoriteNumber"}, {":size": 0}))).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"KeyConditionExpression": "#qha = :qhv",
					"FilterExpression": "(size (#fn) <> :size)",
					"ExpressionAttributeNames": {"#qha": "id", "#fn": "favoriteNumber"},
					"ExpressionAttributeValues": {":qhv": {"N": "1"}, ":size": {"N": "0"}}
				});
			});

			it("Should keep a raw condition in group() that comes before the key condition", async () => {
				await Model.query(new dynamoose.Condition().group(() => raw("#fn > :fn", {"#fn": "favoriteNumber"}, {":fn": 5})).and().where("id").eq(1)).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"KeyConditionExpression": "#qha = :qhv",
					"FilterExpression": "(#fn > :fn)",
					"ExpressionAttributeNames": {"#qha": "id", "#fn": "favoriteNumber"},
					"ExpressionAttributeValues": {":qhv": {"N": "1"}, ":fn": {"N": "5"}}
				});
			});

			it("Should number the condition's names and values after the ones the raw condition uses", async () => {
				await Model.query(new dynamoose.Condition().parenthesis(raw("#a0 > :v0", {"#a0": "favoriteNumber"}, {":v0": 5})).and().where("id").eq(1)).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"KeyConditionExpression": "#qha = :qhv",
					"FilterExpression": "(#a0 > :v0)",
					"ExpressionAttributeNames": {"#qha": "id", "#a0": "favoriteNumber"},
					"ExpressionAttributeValues": {":qhv": {"N": "1"}, ":v0": {"N": "5"}}
				});
			});

			it("Should give the hash key condition a free value placeholder when the raw condition uses :qhv", async () => {
				await Model.query(new dynamoose.Condition().where("id").eq(1).parenthesis(raw("#fn > :qhv", {"#fn": "favoriteNumber"}, {":qhv": 5}))).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"KeyConditionExpression": "#qha1 = :qhv1",
					"FilterExpression": "(#fn > :qhv)",
					"ExpressionAttributeNames": {"#qha1": "id", "#fn": "favoriteNumber"},
					"ExpressionAttributeValues": {":qhv1": {"N": "1"}, ":qhv": {"N": "5"}}
				});
			});

			it("Should give the hash key condition a free name placeholder when the raw condition uses #qha", async () => {
				await Model.query(new dynamoose.Condition().where("id").eq(1).parenthesis(raw("#qha > :fn", {"#qha": "favoriteNumber"}, {":fn": 5}))).exec();
				expect(queryParams).toEqual({
					"TableName": "Cat",
					"KeyConditionExpression": "#qha1 = :qhv1",
					"FilterExpression": "(#qha > :fn)",
					"ExpressionAttributeNames": {"#qha1": "id", "#qha": "favoriteNumber"},
					"ExpressionAttributeValues": {":qhv1": {"N": "1"}, ":fn": {"N": "5"}}
				});
			});

			it("Should give the range key condition free value placeholders when the raw condition uses :qrv_1", async () => {
				await RangeModel.query(new dynamoose.Condition().where("id").eq(1).and().where("name").between("a", "m").and().parenthesis(raw("#c = :qrv_1", {"#c": "color"}, {":qrv_1": "red"}))).exec();
				expect(queryParams).toEqual({
					"TableName": "Dog",
					"KeyConditionExpression": "#qha = :qhv AND #qra1 BETWEEN :qrv1_1 AND :qrv1_2",
					"FilterExpression": "(#c = :qrv_1)",
					"ExpressionAttributeNames": {"#qha": "id", "#qra1": "name", "#c": "color"},
					"ExpressionAttributeValues": {":qhv": {"N": "1"}, ":qrv1_1": {"S": "a"}, ":qrv1_2": {"S": "m"}, ":qrv_1": {"S": "red"}}
				});
			});

			it("Should use a raw condition in parenthesis() in a scan", async () => {
				const request = await Model.scan(new dynamoose.Condition().where("name").eq("Bob").or().parenthesis(new dynamoose.Condition({"FilterExpression": "attribute_exists(#fn)", "ExpressionAttributeNames": {"#fn": "favoriteNumber"}}))).getRequest();
				expect(request).toEqual({"TableName": "Cat", "FilterExpression": "#a0 = :v0 OR (attribute_exists(#fn))", "ExpressionAttributeNames": {"#a0": "name", "#fn": "favoriteNumber"}, "ExpressionAttributeValues": {":v0": {"S": "Bob"}}});
			});

			it("Should throw for two raw conditions that use one placeholder for different values", async () => {
				const condition = new dynamoose.Condition().parenthesis(raw("#fn > :n", {"#fn": "favoriteNumber"}, {":n": 5})).and().parenthesis(raw("#fn < :n", {"#fn": "favoriteNumber"}, {":n": 9}));
				await expect(Model.scan(condition).getRequest()).rejects.toEqual(new CustomError.InvalidParameter("The raw condition uses \":n\" for {\"N\":\"9\"}, but the condition already uses it for {\"N\":\"5\"}. Give each raw condition its own placeholders."));
			});

			it("Should allow two raw conditions that use one placeholder for the same value", async () => {
				const request = await Model.scan(new dynamoose.Condition().parenthesis(raw("#fn > :n", {"#fn": "favoriteNumber"}, {":n": 5})).or().parenthesis(raw("#fn = :n", {"#fn": "favoriteNumber"}, {":n": 5}))).getRequest();
				expect(request).toEqual({"TableName": "Cat", "FilterExpression": "(#fn > :n) OR (#fn = :n)", "ExpressionAttributeNames": {"#fn": "favoriteNumber"}, "ExpressionAttributeValues": {":n": {"N": "5"}}});
			});

			it("Should allow two raw conditions that use one placeholder for one map with its keys in another order", async () => {
				const request = await Model.scan(new dynamoose.Condition().parenthesis(raw("#n = :m", {"#n": "name"}, {":m": {"a": 1, "b": 2}})).or().parenthesis(raw("#n <> :m", {"#n": "name"}, {":m": {"b": 2, "a": 1}}))).getRequest();
				expect(request).toEqual({"TableName": "Cat", "FilterExpression": "(#n = :m) OR (#n <> :m)", "ExpressionAttributeNames": {"#n": "name"}, "ExpressionAttributeValues": {":m": {"M": {"a": {"N": "1"}, "b": {"N": "2"}}}}});
			});

			it("Should allow two raw conditions that use one placeholder for one set with its elements in another order", async () => {
				const request = await Model.scan(new dynamoose.Condition().parenthesis(raw("#n = :s", {"#n": "name"}, {":s": {"SS": ["x", "y"]}})).or().parenthesis(raw("#n <> :s", {"#n": "name"}, {":s": {"SS": ["y", "x"]}}))).getRequest();
				expect(request).toEqual({"TableName": "Cat", "FilterExpression": "(#n = :s) OR (#n <> :s)", "ExpressionAttributeNames": {"#n": "name"}, "ExpressionAttributeValues": {":s": {"SS": ["x", "y"]}}});
			});

			it("Should throw for two raw conditions that use one placeholder for maps with different values", async () => {
				const condition = new dynamoose.Condition().parenthesis(raw("#n = :m", {"#n": "name"}, {":m": {"a": 1, "b": 2}})).or().parenthesis(raw("#n <> :m", {"#n": "name"}, {":m": {"b": 3, "a": 1}}));
				await expect(Model.scan(condition).getRequest()).rejects.toEqual(new CustomError.InvalidParameter("The raw condition uses \":m\" for {\"M\":{\"b\":{\"N\":\"3\"},\"a\":{\"N\":\"1\"}}}, but the condition already uses it for {\"M\":{\"a\":{\"N\":\"1\"},\"b\":{\"N\":\"2\"}}}. Give each raw condition its own placeholders."));
			});
		});
	});

	describe("Nested attributes named like a key attribute", () => {
		// A nested segment's placeholder isn't the key attribute, so its condition stays in the FilterExpression.
		let Pet;
		beforeEach(() => {
			queryPromiseResolver = () => ({"Items": []});
			Pet = dynamoose.model("Pet", {"id": {"type": String, "hashKey": true}, "kind": {"type": String, "rangeKey": true}, "owner": {"type": String, "index": {"type": "global", "rangeKey": "status", "name": "ownerStatusGI"}}, "status": String, "meta": {"type": Object, "schema": {"status": String, "owner": String, "kind": String}}});
			new dynamoose.Table("Pet", [Pet]);
		});

		it("Should keep a nested segment named like the index's range key in the FilterExpression", async () => {
			await Pet.query("owner").eq("o").filter("meta.status").eq("a").using("ownerStatusGI").exec();
			expect(queryParams).toEqual({
				"TableName": "Pet",
				"IndexName": "ownerStatusGI",
				"KeyConditionExpression": "#qha = :qhv",
				"FilterExpression": "#a1_0.#a1_1 = :v1",
				"ExpressionAttributeNames": {"#qha": "owner", "#a1_0": "meta", "#a1_1": "status"},
				"ExpressionAttributeValues": {":qhv": {"S": "o"}, ":v1": {"S": "a"}}
			});
		});

		it("Should keep a nested segment named like the index's hash key in the FilterExpression when it comes first", async () => {
			await Pet.query("meta.owner").eq("a").where("owner").eq("o").using("ownerStatusGI").exec();
			expect(queryParams.KeyConditionExpression).toEqual("#qha = :qhv");
			expect(queryParams.FilterExpression).toEqual("#a0_0.#a0_1 = :v0");
			expect(queryParams.ExpressionAttributeNames).toEqual({"#qha": "owner", "#a0_0": "meta", "#a0_1": "owner"});
			expect(queryParams.ExpressionAttributeValues).toEqual({":qhv": {"S": "o"}, ":v0": {"S": "a"}});
		});

		it("Should keep a nested segment named like the table's range key in the FilterExpression", async () => {
			await Pet.query("id").eq("i").filter("meta.kind").eq("a").exec();
			expect(queryParams.KeyConditionExpression).toEqual("#qha = :qhv");
			expect(queryParams.FilterExpression).toEqual("#a1_0.#a1_1 = :v1");
			expect(queryParams.ExpressionAttributeNames).toEqual({"#qha": "id", "#a1_0": "meta", "#a1_1": "kind"});
		});
	});
});
