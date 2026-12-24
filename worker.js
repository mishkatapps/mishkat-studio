importScripts('vendor/lame.js', 'engine.js');
onmessage = e => {
  try { postMessage({ id: e.data.id, ok: self.MishkatEngine.ops[e.data.op](e.data) }); }
  catch (err) { postMessage({ id: e.data.id, err: String(err && err.message || err) }); }
};
