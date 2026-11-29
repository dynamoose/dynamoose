const utils = require("../../../dist/utils").default;

describe("utils.dynamoose.required_values_present", () => {
	it("Should be a function", () => {
		expect(utils.dynamoose.required_values_present).toBeInstanceOf(Function);
	});

	const tests = [
		{"name": "a value that is there", "input": [{"data": {"name": "a"}}, "data.name"], "output": true},
		{"name": "a value that is 0, false or an empty string", "input": [{"data": {"a": 0, "b": false, "c": ""}}, "data.a"], "output": true},
		{"name": "a missing value", "input": [{"data": {}}, "data.name"], "output": false},
		{"name": "a null value", "input": [{"data": {"name": null}}, "data.name"], "output": false},
		{"name": "a value whose parent is missing", "input": [{"data": {}}, "data.address.street"], "output": true},
		{"name": "a value whose parent is null", "input": [{"data": {"address": null}}, "data.address.street"], "output": true},
		{"name": "a top-level value that is there", "input": [{"name": "a"}, "name"], "output": true},
		{"name": "a missing top-level value", "input": [{}, "name"], "output": false},
		{"name": "a value in each element of a list", "input": [{"data": {"people": [{"id": 1}, {"id": 2}]}}, "data.people.0.id"], "output": true},
		{"name": "a value missing in one element of a list", "input": [{"data": {"people": [{"id": 1}, {}]}}, "data.people.0.id"], "output": false},
		{"name": "a list element that is null", "input": [{"data": {"people": [null, {"id": 1}]}}, "data.people.0.id"], "output": true},
		{"name": "an empty list", "input": [{"data": {"people": []}}, "data.people.0.id"], "output": true},
		{"name": "elements of a list of values", "input": [{"tags": ["a", "b"]}, "tags.0"], "output": true},
		{"name": "an empty list of values", "input": [{"tags": []}, "tags.0"], "output": false},
		{"name": "a null element of a list of values", "input": [{"tags": ["a", null]}, "tags.0"], "output": false},
		{"name": "lists in lists", "input": [{"grid": [[{"v": 1}], [{"v": 2}]]}, "grid.0.0.v"], "output": true},
		{"name": "a value missing in a list in a list", "input": [{"grid": [[{"v": 1}], [{}]]}, "grid.0.0.v"], "output": false},
		{"name": "a list where the path names a property", "input": [{"data": [{"id": 1}]}, "data.id"], "output": false},
		{"name": "an index part over a map", "input": [{"data": {"0": {"id": 1}}}, "data.0.id"], "output": true},
		{"name": "a part over a value that isn't an object", "input": [{"data": "text"}, "data.name"], "output": false},
		{"name": "an undefined object", "input": [undefined, "name"], "output": false},
		{"name": "a null object", "input": [null, "name"], "output": false}
	];

	tests.forEach((test) => {
		it(`Should return ${test.output} for ${test.name}`, () => {
			expect(utils.dynamoose.required_values_present(...test.input)).toEqual(test.output);
		});
	});
});
