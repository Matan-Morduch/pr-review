// Loaded by the fake ssh for a host with a file in <sandbox>/full: that machine says it has almost no memory left.
const fs = require('fs'), os = require('os')
const read = fs.readFileSync
os.freemem = () => 1024 ** 3
fs.readFileSync = (file, ...rest) => (file === '/proc/meminfo' ? 'MemAvailable: 1048576 kB\n' : read(file, ...rest))
