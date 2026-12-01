import net from 'node:net';
import dgram from 'node:dgram';
/** Installed before importing the application graph; native external providers are overridden too. */
export function restrictNetwork(ports: number[]) {
  const original=net.Socket.prototype.connect;
  net.Socket.prototype.connect=function(this: net.Socket,...args: unknown[]){
    let first: any=args[0];while(Array.isArray(first))first=first[0];
    const host=typeof first==='object'?first.host||'localhost':typeof args[1]==='string'?args[1]:'localhost';
    const port=Number(typeof first==='object'?first.port:first);
    if(!['127.0.0.1','::1','localhost'].includes(host)||!ports.includes(port))throw new Error(`Integration egress denied: ${host}:${port}`);
    return (original as Function).apply(this,args);
  } as typeof original;
  const originalSend=dgram.Socket.prototype.send;
  dgram.Socket.prototype.send=function(){throw new Error('Integration UDP egress denied');} as typeof originalSend;
  return ()=>{net.Socket.prototype.connect=original;dgram.Socket.prototype.send=originalSend;};
}
