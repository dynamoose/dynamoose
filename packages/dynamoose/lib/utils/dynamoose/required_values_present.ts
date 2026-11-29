// Whether every value an attribute path names in an object is there, as the required check reads it, so a required attribute can't be missing there.
// A `.0` part stands for each element of a list, and a value whose parent is missing (`undefined` or `null`) isn't checked.
// A `.0` part over a value that isn't a list, or a part over a value that isn't an object, can't be decided here, so it counts as not there and the full check runs.
const required_values_present = (object: any, attribute: string): boolean => {
	const parts = attribute.split(".");
	const present = (value: any, index: number): boolean => {
		const part = parts[index];
		let children: any[];
		if (Array.isArray(value)) {
			// The full check reads the first element of a list of required values even when the list is empty, and finds it missing.
			if (part !== "0" || value.length === 0 && index === parts.length - 1) {
				return false;
			}
			children = value;
		} else if (typeof value === "object") {
			children = [value[part]];
		} else {
			return false;
		}
		const isLast = index === parts.length - 1;
		return children.every((child) => {
			if (child === undefined || child === null) {
				return !isLast;
			}
			return isLast || present(child, index + 1);
		});
	};
	return object !== undefined && object !== null && present(object, 0);
};

export default required_values_present;
