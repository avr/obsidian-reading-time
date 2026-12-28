import fs from "fs";

const targetVersion = process.argv[2] ?? process.env.npm_package_version;

if (!targetVersion) {
	console.error("Please provide a version number as an argument or via npm version.");
	process.exit(1);
}

// Update package.json when invoked directly with a CLI argument
if (process.argv[2]) {
	const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
	packageJson.version = targetVersion;
	fs.writeFileSync("package.json", JSON.stringify(packageJson, null, "\t") + "\n");
}

// Read minAppVersion from manifest.json and update version
const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const { minAppVersion } = manifest;
manifest.version = targetVersion;
fs.writeFileSync("manifest.json", JSON.stringify(manifest, null, "\t") + "\n");

// Record targetVersion -> minAppVersion in versions.json
const versions = JSON.parse(fs.readFileSync("versions.json", "utf8"));
versions[targetVersion] = minAppVersion;
fs.writeFileSync("versions.json", JSON.stringify(versions, null, "\t") + "\n");

console.log(`Updated version to ${targetVersion} (minAppVersion: ${minAppVersion}).`);
