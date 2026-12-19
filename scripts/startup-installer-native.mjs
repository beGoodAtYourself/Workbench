// Native QA installer lifecycle only. Never runs the workbench application.
// node scripts/startup-installer-native.mjs [startupqa installer path]
import {runInstallerQa} from './installer-qa.mjs';

await runInstallerQa();
