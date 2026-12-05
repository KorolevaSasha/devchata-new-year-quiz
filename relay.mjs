// Each guest shares an individual ECDH key with the host named in the QR.
const bytes=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const algorithm={name:'ECDH',namedCurve:'P-256'};
export async function roomRelay({room,host,storeKey,invite,onInvite,onPacket,onIdle,onListening}){
  if(!host&&!/^[\w-]{87}$/.test(invite))return;
  const saved=host&&localStorage.getItem(storeKey);
  const pair=saved?JSON.parse(saved):null;
  let priv,pub;
  if(pair){priv=await crypto.subtle.importKey('jwk',pair.private,algorithm,false,['deriveKey']);pub=pair.public}
  else{
    const keys=await crypto.subtle.generateKey(algorithm,true,['deriveKey']);
    priv=keys.privateKey;pub=encode(await crypto.subtle.exportKey('raw',keys.publicKey));
    if(host)localStorage.setItem(storeKey,JSON.stringify({private:await crypto.subtle.exportKey('jwk',priv),public:pub}));
  }
  if(host)onInvite(pub);
  async function shared(remote){
    const k=await crypto.subtle.importKey('raw',bytes(remote),algorithm,false,[]);
    return crypto.subtle.deriveKey({name:'ECDH',public:k},priv,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  const base='devchata-v1/'+room+'/', incoming=host?'in':'out', outgoing=host?'out':'in';
  const client=mqtt.connect('wss://broker.emqx.io:8084/mqtt',{reconnectPeriod:2500,connectTimeout:8000,clean:true,queueQoSZero:false});
  const guests=new Map();
  function channel(guest){
    const key=shared(host?guest:invite);
    let sending=Promise.resolve(), receiving=Promise.resolve();
    const ch={seen:Date.now(),get open(){return client.connected},send(msg){
      sending=sending.then(async()=>{
        if(!client.connected)return;
        const iv=crypto.getRandomValues(new Uint8Array(12));
        const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(outgoing)},await key,new TextEncoder().encode(JSON.stringify(msg)));
        const packet=new Uint8Array(12+cipher.byteLength);packet.set(iv);packet.set(new Uint8Array(cipher),12);
        client.publish(base+outgoing+'/'+guest,packet);
      }).catch(()=>{});
    },receive(packet){
      receiving=receiving.then(async()=>{
        const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:packet.slice(0,12),additionalData:new TextEncoder().encode(incoming)},await key,packet.slice(12));
        ch.seen=Date.now();onPacket(ch,JSON.parse(new TextDecoder().decode(data)));
      }).catch(()=>{});
    }};
    return ch;
  }
  const guestChannel=host?null:channel(pub);
  client.on('connect',()=>client.subscribe(base+incoming+'/'+(host?'+':pub),err=>{if(!err)onListening()}));
  client.on('error',()=>{});
  client.on('message',(topic,payload)=>{
    const guest=topic.slice((base+incoming+'/').length);
    if(!/^[\w-]{87}$/.test(guest)||payload.length>60000)return;
    if(!host){if(guest===pub)guestChannel.receive(payload);return}
    if(!guests.has(guest)){if(guests.size>=32)return;guests.set(guest,channel(guest))}
    guests.get(guest).receive(payload);
  });
  if(host)setInterval(()=>{for(const [k,c] of guests)if(Date.now()-c.seen>45000){guests.delete(k);onIdle(c)}},10000);
  return guestChannel;
}
