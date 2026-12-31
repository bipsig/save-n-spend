// Preloaded by `npm start` and `npm run ios` (NODE_OPTIONS=--require): Expo starts Metro with no
// host, so it listens on every network interface even with --localhost, and anyone on the same
// Wi-Fi could fetch the app's source. Every server this process opens without a host listens
// on loopback instead, and Expo hands the simulator `localhost` unless told another host.
const net = require("node:net");

const LOOPBACK = "127.0.0.1";
const listen = net.Server.prototype.listen;

net.Server.prototype.listen = function (...args) {
  const [first] = args;
  if (first && typeof first === "object" && !Array.isArray(first)) {
    if (first.host === undefined && first.path === undefined && first.fd === undefined) args[0] = { ...first, host: LOOPBACK };
  }
  else if (args.length === 0 || typeof first === "function") {
    args.unshift(0, LOOPBACK);
  }
  else if (typeof first === "number" || (typeof first === "string" && /^\d+$/.test(first)) || first === undefined) {
    if (typeof args[1] !== "string") args.splice(1, 0, LOOPBACK);
  }
  return listen.apply(this, args);
};

process.env.REACT_NATIVE_PACKAGER_HOSTNAME ??= "localhost";
