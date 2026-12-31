import { analyze } from './analyze.mjs';
onmessage = ({ data }) => postMessage(analyze(data.samples, data.rate));
