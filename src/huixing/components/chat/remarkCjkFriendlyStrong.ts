import { cjkFriendlyStrong } from './cjkFriendlyStrong';

interface ProcessorData {
  micromarkExtensions?: unknown[];
}

/** Register the CJK-aware micromark extension used by both chat renderers. */
const remarkCjkFriendlyStrong = function (this: any) {
  const data = this.data() as ProcessorData;
  const extensions = data.micromarkExtensions || (data.micromarkExtensions = []);
  extensions.push(cjkFriendlyStrong());
};

export default remarkCjkFriendlyStrong;
