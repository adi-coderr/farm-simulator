// Sculpts animals in the background, so that the page never stops while they are made.
import { sculpt } from './sculpt.js';

self.onmessage = ({ data: { key, rough } }) => {
  const d = sculpt(key, rough ? 1.9 : 1);
  self.postMessage({ key, rough, d }, [d.position, d.normal, d.colour, d.info, d.comb, d.skinIndex, d.skinWeight, d.index].map((a) => a.buffer));
};
