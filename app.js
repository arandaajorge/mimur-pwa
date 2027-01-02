const SUPABASE_URL = "https://hzkaiqurrzqngzanmppg.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_M6WRSPuHgpesswt0CHjL4A_ckRPOF1R";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = id => document.getElementById(id);
const money = n => n == null ? 'Por confirmar' : new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',maximumFractionDigits:0}).format(n);
const safe = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fecha = v => v ? new Date(v).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Mexico_City'}) : 'Por confirmar';
const fechaZona = (v,z) => { const zona=typeof z==='string'&&z.trim()?z:'America/Mexico_City'; try{return v?new Date(v).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short',timeZone:zona}):'Por confirmar';}catch{return fecha(v);} };
const one = v => Array.isArray(v) ? v[0] : v;
const node = (tag,text,cls) => {const n=document.createElement(tag); if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const button = (text,fn) => {const b=node('button',text);b.type='button';b.onclick=fn;return b;};
const line = (parent,text) => parent.appendChild(node('p',text));
const getUser = async () => {const {data,error}=await supabaseClient.auth.getUser();return error?null:data.user;};
const leerCoordenadas = (latitud,longitud,etiqueta) => {
 const a=String(latitud??'').trim(), b=String(longitud??'').trim();
 if(!a&&!b)return {latitude:null,longitude:null};
 if(!a||!b)throw new Error('Completa latitud y longitud de '+etiqueta+', o deja ambos campos vacíos.');
 const latitude=Number(a),longitude=Number(b);
 if(!Number.isFinite(latitude)||latitude < -90||latitude > 90||!Number.isFinite(longitude)||longitude < -180||longitude > 180)throw new Error('Las coordenadas de '+etiqueta+' no son válidas.');
 return {latitude,longitude};
};
let mapaSelectorUbicacion=null, marcadorUbicacion=null, puntoUbicacionPendiente=null;
const campoUbicacion=()=>({lat:$('lead')?.elements.latitude,lon:$('lead')?.elements.longitude});
function mostrarEstadoUbicacion(lat,lon,mensaje){
 const estado=$('estadoUbicacionMusico');
 if(estado)estado.textContent=mensaje||((lat&&lon)?'Punto seleccionado. Se guardará como ubicación base privada; en el mapa público aparecerá desplazado de forma aproximada.':'Todavía no has seleccionado una ubicación base.');
}
function abrirMapaUbicacion(lat,lon){
 const panel=$('selectorUbicacionMusico');if(!panel)return;
 if(!window.L){alert('No se pudo cargar el mapa. Revisa tu conexión e intenta de nuevo.');return;}
 panel.hidden=false;
 if(!mapaSelectorUbicacion){
  mapaSelectorUbicacion=L.map('mapaSelectorUbicacion').setView([19.4326,-99.1332],11);
  // OpenStreetMap estándar: no requiere API key.
  const capaOSM=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
   maxZoom:19,
   attribution:'© OpenStreetMap contributors'
  });
  capaOSM.addTo(mapaSelectorUbicacion);
  mapaSelectorUbicacion.on('click',e=>colocarMarcadorUbicacion(e.latlng.lat,e.latlng.lng));
 }
 const punto=Number.isFinite(Number(lat))&&Number.isFinite(Number(lon))?[Number(lat),Number(lon)]:null;
 if(punto){mapaSelectorUbicacion.setView(punto,15);colocarMarcadorUbicacion(punto[0],punto[1]);}
 setTimeout(()=>mapaSelectorUbicacion.invalidateSize(),120);
}
function colocarMarcadorUbicacion(lat,lon){
 puntoUbicacionPendiente={lat:Number(lat),lon:Number(lon)};
 if(!marcadorUbicacion)marcadorUbicacion=L.marker([lat,lon],{draggable:true}).addTo(mapaSelectorUbicacion);
 else marcadorUbicacion.setLatLng([lat,lon]);
 marcadorUbicacion.off('dragend').on('dragend',e=>{const p=e.target.getLatLng();puntoUbicacionPendiente={lat:p.lat,lon:p.lng};});
 mostrarEstadoUbicacion(lat,lon,'Punto marcado. Pulsa “Usar este punto” para guardarlo en el perfil.');
}
$('abrirSelectorUbicacion')?.addEventListener('click',()=>{
 const {lat,lon}=campoUbicacion();abrirMapaUbicacion(lat?.value,lon?.value);
});
$('confirmarUbicacionMusico')?.addEventListener('click',()=>{
 if(!puntoUbicacionPendiente){alert('Toca el mapa para elegir un punto.');return;}
 const {lat,lon}=campoUbicacion();lat.value=puntoUbicacionPendiente.lat.toFixed(6);lon.value=puntoUbicacionPendiente.lon.toFixed(6);
 $('selectorUbicacionMusico').hidden=true;mostrarEstadoUbicacion(lat.value,lon.value,'Ubicación base seleccionada. Recuerda guardar tu perfil para conservarla.');
});
$('cancelarUbicacionMusico')?.addEventListener('click',()=>{$('selectorUbicacionMusico').hidden=true;});
document.querySelectorAll('[data-geolocate]').forEach(b=>b.addEventListener('click',()=>{
 const tipo=b.dataset.geolocate,form=b.closest('form');
 if(!navigator.geolocation){alert('Este navegador no ofrece geolocalización. Puedes elegir el punto manualmente en el mapa.');return;}
 b.disabled=true;b.textContent='Obteniendo ubicación…';
 navigator.geolocation.getCurrentPosition(pos=>{
  const lat=form.elements[tipo==='event'?'eventLatitude':'latitude'],lon=form.elements[tipo==='event'?'eventLongitude':'longitude'];
  if(tipo==='event'&&lat&&lon){lat.value=pos.coords.latitude.toFixed(6);lon.value=pos.coords.longitude.toFixed(6);}
  if(tipo==='musician'){
   // Guardamos la coordenada base en campos privados; la RPC pública solo entrega
   // el punto aproximado generado en servidor. No hace falta arrastrar un marcador.
   lat.value=pos.coords.latitude.toFixed(6);
   lon.value=pos.coords.longitude.toFixed(6);
   $('selectorUbicacionMusico').hidden=true;
   puntoUbicacionPendiente=null;
   mostrarEstadoUbicacion(lat.value,lon.value,'Ubicación base capturada. Se guardará de forma privada; los clientes solo verán una referencia desplazada y aproximada. Guarda tu perfil para conservarla.');
  }
  b.disabled=false;b.textContent=tipo==='event'?'Usar ubicación del recinto':'Usar mi ubicación actual';
 },err=>{
  alert(err.code===1?'No se concedió permiso de ubicación. Puedes elegir el punto manualmente en el mapa.':'No se pudo obtener la ubicación. Intenta de nuevo o elige el punto manualmente en el mapa.');
  b.disabled=false;b.textContent=tipo==='event'?'Usar ubicación del recinto':'Usar mi ubicación actual';
 },{enableHighAccuracy:false,timeout:10000,maximumAge:300000});
}));

// Zonas IANA para interpretar la hora local del evento (no la del dispositivo).
const zonasHorariasMexico = [
 ['America/Mexico_City','Centro · CDMX'],
 ['America/Cancun','Quintana Roo · Cancún'],
 ['America/Merida','Península · Mérida'],
 ['America/Monterrey','Noreste · Monterrey'],
 ['America/Chihuahua','Chihuahua'],
 ['America/Ciudad_Juarez','Ciudad Juárez'],
 ['America/Mazatlan','Pacífico · Mazatlán'],
 ['America/Hermosillo','Sonora · Hermosillo'],
 ['America/Tijuana','Baja California · Tijuana']
];
function selectorHorarioMexico(nombre) {
 const sel=document.createElement('select');sel.name=nombre;sel.required=true;
 for(const [valor,etiqueta] of zonasHorariasMexico){const op=document.createElement('option');op.value=valor;op.textContent=etiqueta;sel.append(op);}
 return sel;
}
function instanteLocalMexico(fecha,hora,zona) {
 if(!zonasHorariasMexico.some(([z])=>z===zona)||!/^\d{4}-\d{2}-\d{2}$/.test(fecha)||!/^\d{2}:\d{2}$/.test(hora))return new Date(NaN);
 const base=Date.parse(fecha+'T'+hora+':00Z');
 if(!Number.isFinite(base))return new Date(NaN);
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zona,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const esperado=fecha+'T'+hora;
 const candidatos=new Set();
 for(const delta of [-36,-12,0,12,36]){
  const t=base+delta*3600000;
  const p=Object.fromEntries(fmt.formatToParts(new Date(t)).map(x=>[x.type,x.value]));
  const local=p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
  const offset=Date.parse(local+':00Z')-t;
  const candidato=base-offset;
  const q=Object.fromEntries(fmt.formatToParts(new Date(candidato)).map(x=>[x.type,x.value]));
  if(q.year+'-'+q.month+'-'+q.day+'T'+q.hour+':'+q.minute===esperado)candidatos.add(candidato);
 }
 // Una hora inexistente o ambigua por cambio horario requiere otra selección.
 return candidatos.size===1?new Date([...candidatos][0]):new Date(NaN);
}
const entidadesMexico = ["Aguascalientes","Baja California","Baja California Sur","Campeche","Chiapas","Chihuahua","CDMX","Coahuila","Colima","Durango","Edomex","Guanajuato","Guerrero","Hidalgo","Jalisco","Michoacán","Morelos","Nayarit","Nuevo León","Oaxaca","Puebla","Querétaro","Quintana Roo","San Luis Potosí","Sinaloa","Sonora","Tabasco","Tamaulipas","Tlaxcala","Veracruz","Yucatán","Zacatecas"];
const normalizarBusqueda = value => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLowerCase();
const estadoNormalizado = v => normalizarBusqueda(v).replace(/[^a-z0-9 ]/g,'').trim();
function entidadDeZona(zona) {
 const partes=String(zona||'').split(',').map(x=>x.trim());
 if(partes.length<2)return '';
 const e=estadoNormalizado(partes.at(-1));
 if(['ciudad de mexico','distrito federal','df'].includes(e))return 'CDMX';
 if(['estado de mexico','edomex'].includes(e))return 'Edomex';
 return entidadesMexico.find(x=>estadoNormalizado(x)===e)||'';
}
function selectorEntidad(id,required=false) {
 const sel=document.createElement('select');sel.id=id;sel.name=id;sel.required=required;
 const vacia=document.createElement('option');vacia.value='';vacia.textContent=required?'Selecciona un estado':'Todo México';sel.append(vacia);
 for(const e of entidadesMexico){const op=document.createElement('option');op.value=e;op.textContent=e==='CDMX'?'Ciudad de México':e==='Edomex'?'Estado de México':e;sel.append(op);}
 return sel;
}
function instalarUbicacionesNacionales(){
 const filtrarSugerencias=(campo,selector)=>{
  const lista=campo?.list;if(!lista||!selector)return;
  const opciones=Array.from(lista.options,o=>({value:o.value,estado:entidadDeZona(o.value)}));
  const actualizar=()=>{const estado=selector.value;lista.replaceChildren(...opciones.filter(o=>!estado||o.estado===estado).map(o=>{const op=document.createElement('option');op.value=o.value;return op;}));};
  selector.addEventListener('change',actualizar);
  campo.form?.addEventListener('reset',()=>setTimeout(actualizar,0));
  actualizar();
 };
 const filtro=$('zone');if(!filtro)return;
 const label=document.createElement('label');label.textContent='Estado';const estado=selectorEntidad('estadoBusqueda');label.append(estado);
 filtro.closest('label').before(label);
 filtrarSugerencias(filtro,estado);
 estado.addEventListener('change',()=>{filtro.value='';render();});
 for(const [formId,nombre,ident] of [['lead','zone','estadoMusico'],['requestForm','eventZone','estadoEvento']]){
  const form=$(formId),zona=form?.elements[nombre];if(!zona)continue;
  const l=document.createElement('label');l.textContent='Estado *';const sel=selectorEntidad(ident,true);l.append(sel);zona.closest('label').before(l);
  filtrarSugerencias(zona,sel);
  zona.placeholder='Municipio o alcaldía, o zona de servicio';
 }
}
function zonaNacional(zona,estado){
 const texto=String(zona||'').trim();const partes=texto.split(',').map(x=>x.trim());
 if(partes.length>1&&entidadDeZona(texto))partes.pop();
 return partes.join(', ')+', '+estado;
}
function sincronizarEstadoZona(form,nombre,ident){
 const campo=form.elements[nombre],sel=form.elements[ident];if(!campo||!sel)return;
 const e=entidadDeZona(campo.value);sel.value=e;sel.dispatchEvent(new Event('change'));
}
instalarUbicacionesNacionales();

let vista="inicio", retornoPerfil="explorar";
const perfilesDemostracion = [
 {id:'demo-serenata', name:'Mariachi de la Alameda', genre:'Mariachi', zone:'Cuauhtémoc, CDMX', foto:'mariachis.webp', bio:'Serenatas y celebraciones con un repertorio de rancheras y sones.', members:'Seis integrantes', repertoire:'Ranchera, bolero ranchero y son jalisciense'},
 {id:'demo-solista', name:'Río Acústico', genre:'Solista', zone:'Coyoacán, CDMX', foto:'solistas.webp', bio:'Voz y guitarra para cenas, recepciones y reuniones íntimas.', members:'Un intérprete', repertoire:'Bolero, trova y pop acústico'},
 {id:'demo-dj', name:'DJ Alba Noche', genre:'DJ', zone:'Benito Juárez, CDMX', foto:'dj.webp', bio:'Sesiones para fiestas y eventos con música de distintas épocas.', equipment:'Consola, sonido e iluminación', repertoire:'House, pop y éxitos bailables'},
 {id:'demo-rock', name:'Circuito Índigo', genre:'Rock / Pop', zone:'Miguel Hidalgo, CDMX', foto:'rock-pop.webp', bio:'Una banda de directo con clásicos del rock en español y pop de los dos miles.', members:'Cuatro integrantes', repertoire:'Rock en español, pop e indie'},
 {id:'demo-norteno', name:'Norte de Medianoche', genre:'Norteño', zone:'Azcapotzalco, CDMX', foto:'norteno.webp', bio:'Acordeón y bajo sexto para reuniones familiares y fiestas.', members:'Cuatro integrantes', repertoire:'Norteño, polka y cumbia norteña'},
 {id:'demo-versatil', name:'Orquesta Luz de Patio', genre:'Grupo versátil', zone:'Iztapalapa, CDMX', foto:'versatiles.webp', bio:'Un grupo de baile que alterna música tropical y éxitos de varias décadas.', members:'Ocho integrantes', repertoire:'Salsa, cumbia, merengue y pop'},
 {id:'demo-banda', name:'Banda Bronce del Valle', genre:'Banda sinaloense', zone:'Iztapalapa, CDMX', foto:'banda-regional.webp', bio:'Metales y percusión para fiestas y celebraciones.', repertoire:'Sones, rancheras y banda'},
 {id:'demo-tropical', name:'Son de la Esquina', genre:'Salsa', zone:'Cuauhtémoc, CDMX', foto:'salsa-tropical.webp', bio:'Salsa y cumbia con percusión en vivo para la pista de baile.', repertoire:'Salsa, cumbia y son cubano'},
 {id:'demo-urbano', name:'Pulso del Barrio', genre:'Hip-hop / Rap', zone:'Azcapotzalco, CDMX', foto:'urbano.webp', bio:'Proyecto de rap en español para foros y festivales.', repertoire:'Hip-hop y rap melódico'},
 {id:'demo-jazz', name:'Trío Medianoche', genre:'Jazz', zone:'Benito Juárez, CDMX', foto:'jazz.webp', bio:'Jazz en vivo para bares, cenas y recepciones.', repertoire:'Estándares de jazz y blues'},
 {id:'demo-clasica', name:'Cuarteto Ámbar', genre:'Clásica', zone:'Miguel Hidalgo, CDMX', foto:'clasica.webp', bio:'Cuarteto de cuerdas para ceremonias y recepciones.', repertoire:'Clásica y arreglos contemporáneos'},
 {id:'demo-tradicional', name:'Son del Patio', genre:'Son jarocho', zone:'Coyoacán, CDMX', foto:'tradicional.webp', bio:'Jaranas y arpa en un formato de son tradicional.', repertoire:'Son jarocho y fandango'}
].map(perfil => ({
 ...perfil,
 demo: true,
 genres: [perfil.genre],
 status: 'Demostración',
 photoUrls: [new URL('assets/' + perfil.foto, location.href).href]
}));
let catalogo=[...perfilesDemostracion], favoritos=new Set(), sesionId=null, epoch=0, perfilAbierto=null, catalogError=false, mapaMusicos=[], ubicacionBusquedaCliente=null;
const estadosOferta={pending:'Pendiente de respuesta',accepted:'Cotización recibida',declined:'Rechazada',withdrawn:'Retirada',expired:'Cotización vencida'};
const estadosSolicitud={open:'Solicitud enviada',matching:'Buscando músicos',offers_received:'Cotizaciones disponibles',booked:'Contratación registrada',cancelled:'Solicitud cancelada',completed:'Evento finalizado'};
const estadosPago={pending:'Pendiente de pago',processing:'Procesando pago',paid:'Pago recibido',failed:'Pago rechazado',refunded:'Reembolsado',cancelled:'Cancelado'};
const estadosReserva={pending_confirmation:'Reserva registrada. Pago pendiente.',confirmed:'Reserva confirmada',expired:'Reserva vencida',cancelled:'Reserva cancelada',completed:'Evento finalizado'};
// La ubicación del cliente permanece en memoria y nunca se guarda ni se publica.
let dialogoUbicacionCliente=null, ubicacionPromptUser=null;
function prepararAvisoUbicacionCliente(){
 if(dialogoUbicacionCliente)return;
 dialogoUbicacionCliente=document.createElement('dialog');
 dialogoUbicacionCliente.className='location-consent-dialog';
 dialogoUbicacionCliente.innerHTML=`<div class="location-consent-content"><p class="eyebrow">DESCUBRE CERCA DE TI</p><h2>Encuentra músicos cerca de ti</h2><p>Utilizaremos tu ubicación únicamente para mostrarte músicos que se encuentren cerca de ti y facilitar la búsqueda de talento para tu evento.</p><h3>Tu privacidad es importante</h3><ul><li>Tu ubicación real no será visible para otros usuarios.</li><li>No compartiremos tus coordenadas ni tu domicilio con los músicos.</li><li>La ubicación se utilizará para calcular qué músicos están cerca de ti.</li></ul><p class="muted">Puedes rechazar el permiso y seleccionar manualmente una zona de búsqueda.</p><div class="location-consent-actions"><button type="button" class="btn" id="permitirUbicacionCliente">Permitir ubicación</button><button type="button" class="btn secondary" id="elegirZonaCliente">Elegir zona manualmente</button></div><p class="location-consent-status" role="status" aria-live="polite"></p></div>`;
 document.body.append(dialogoUbicacionCliente);
 $('permitirUbicacionCliente').addEventListener('click',obtenerUbicacionCliente);
 $('elegirZonaCliente').addEventListener('click',()=>{localStorage.setItem('mimur-location-consent-'+sesionId,'manual');dialogoUbicacionCliente.close();irVista('explorar','zone');});
 dialogoUbicacionCliente.addEventListener('click',e=>{if(e.target===dialogoUbicacionCliente)dialogoUbicacionCliente.close();});
}
function obtenerUbicacionCliente(){
 const boton=$('permitirUbicacionCliente'),estado=dialogoUbicacionCliente.querySelector('[role="status"]');
 if(!navigator.geolocation){estado.textContent='Este navegador no permite obtener tu ubicación. Puedes elegir una zona manualmente.';return;}
 boton.disabled=true;estado.textContent='Obteniendo ubicación…';
 navigator.geolocation.getCurrentPosition(pos=>{
  ubicacionBusquedaCliente={latitude:pos.coords.latitude,longitude:pos.coords.longitude};
  localStorage.setItem('mimur-location-consent-'+sesionId,'granted');
  dialogoUbicacionCliente.close();renderMapaMusicos();estado.textContent='Ubicación disponible para centrar tu búsqueda.';boton.disabled=false;
 },err=>{
  estado.textContent=err.code===1?'No se concedió el permiso. Puedes elegir una zona manualmente.':'No pudimos obtener tu ubicación. Inténtalo de nuevo o elige una zona manualmente.';boton.disabled=false;
 },{enableHighAccuracy:false,timeout:10000,maximumAge:300000});
}
async function solicitarUbicacionAlCliente(userId){
 if(!userId||ubicacionPromptUser===userId)return;ubicacionPromptUser=userId;
 try{
  const {data,error}=await supabaseClient.from('profiles').select('role').eq('id',userId).single();
  if(error||data?.role!=='customer')return;
  if(localStorage.getItem('mimur-location-consent-'+userId)==='granted')return;
  prepararAvisoUbicacionCliente();if(!dialogoUbicacionCliente.open)dialogoUbicacionCliente.showModal();
 }catch(error){console.warn('No se pudo preparar el permiso de ubicación:',error);}
}
async function cargarMusicosAprobados(){
 const {data,error}=await supabaseClient.from('musicians_catalog').select('id,artist_name,genres,zone,service_radius_km,minimum_price_mxn,event_price_mxn,hourly_price_mxn,bio,experience,repertoire,members,equipment,services,photo_urls,video_url,video_urls,emergency_opt_in,availability').eq('approved',true).not('video_url','is',null).neq('video_url','').order('artist_name');
 catalogError=!!error;if(error)console.error(error);
 catalogo=(data||[]).map(m=>({id:m.id,name:m.artist_name,genre:m.genres?.[0]||'Otro',genres:m.genres||[],zone:m.zone,serviceRadiusKm:m.service_radius_km,price:m.event_price_mxn??m.minimum_price_mxn??m.hourly_price_mxn??null,eventPrice:m.event_price_mxn,hourlyPrice:m.hourly_price_mxn,unit:m.event_price_mxn==null&&m.minimum_price_mxn==null&&m.hourly_price_mxn!=null?'hora':'evento',icon:'🎤',bio:m.bio||'Este músico aún no ha agregado su biografía.',experience:m.experience,repertoire:m.repertoire,members:m.members,equipment:m.equipment,services:m.services,photoUrls:m.photo_urls||[],videoUrl:m.video_url,videoUrls:m.video_urls||[],emergencyOptIn:m.emergency_opt_in,status:m.availability==='available'?'Disponible':m.availability==='emergency_only'?'Emergencias':'Ocupado'}));
 catalogo.push(...perfilesDemostracion);
 render();
 void cargarMapaMusicos();
 if(perfilAbierto){const m=catalogo.find(x=>x.id===perfilAbierto);if(m)abrirPerfilPublicoMusico(m,false);else cerrarPerfil();}
 else if(location.hash.startsWith('#musico-')){const m=catalogo.find(x=>'#musico-'+encodeURIComponent(x.id)===location.hash);if(m)abrirPerfilPublicoMusico(m);}
}
let mapaZoom=1,mapaPanX=0,mapaPanY=0,mapaDrag=null;
function transformarMapa(){
 const world=$('mapaMusicosCanvas')?.querySelector('.map-world');if(world)world.style.transform=`translate(${mapaPanX}px,${mapaPanY}px) scale(${mapaZoom})`;
}
function ajustarZoomMapa(delta){
 mapaZoom=Math.min(3.2,Math.max(.75,mapaZoom+delta));transformarMapa();
}
function configurarMapaInteractivo(){
 const canvas=$('mapaMusicosCanvas'),section=$('mapaMusicos');if(!canvas||canvas.dataset.interactive==='true')return;
 canvas.dataset.interactive='true';
 $('mapZoomIn')?.addEventListener('click',()=>ajustarZoomMapa(.25));
 $('mapZoomOut')?.addEventListener('click',()=>ajustarZoomMapa(-.25));
 $('mapZoomReset')?.addEventListener('click',()=>{mapaZoom=1;mapaPanX=0;mapaPanY=0;transformarMapa();});
 const cerrarMapaAmpliado=()=>{section?.classList.remove('map-expanded');document.body.classList.remove('map-is-expanded');$('mapExpand').hidden=false;$('mapClose').hidden=true;};
 $('mapExpand')?.addEventListener('click',()=>{section?.classList.add('map-expanded');document.body.classList.add('map-is-expanded');$('mapExpand').hidden=true;$('mapClose').hidden=false;mapaZoom=1;mapaPanX=0;mapaPanY=0;transformarMapa();});
 $('mapClose')?.addEventListener('click',cerrarMapaAmpliado);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&section?.classList.contains('map-expanded'))cerrarMapaAmpliado();});
 canvas.addEventListener('pointerdown',e=>{if(e.target.closest('.map-marker'))return;mapaDrag={x:e.clientX,y:e.clientY,panX:mapaPanX,panY:mapaPanY};canvas.setPointerCapture?.(e.pointerId);});
 canvas.addEventListener('pointermove',e=>{if(!mapaDrag)return;mapaPanX=mapaDrag.panX+e.clientX-mapaDrag.x;mapaPanY=mapaDrag.panY+e.clientY-mapaDrag.y;transformarMapa();});
 const soltar=()=>{mapaDrag=null;};canvas.addEventListener('pointerup',soltar);canvas.addEventListener('pointercancel',soltar);
 canvas.addEventListener('wheel',e=>{e.preventDefault();ajustarZoomMapa(e.deltaY<0?.12:-.12);},{passive:false});
}
async function cargarMapaMusicos(){
 const canvas=$('mapaMusicosCanvas');if(!canvas)return;
 configurarMapaInteractivo();
 canvas.replaceChildren(node('div','Cargando músicos en el mapa…','map-loading'));
 const {data,error}=await supabaseClient.rpc('mimur_musician_map');
 if(error){console.error('Mapa MiMuR:',error);mostrarMapaVacio('No pudimos cargar las posiciones en este momento. Prueba buscar músicos desde Explorar.');return;}
 mapaMusicos=(data||[]).filter(m=>Number.isFinite(Number(m.approximate_latitude))&&Number.isFinite(Number(m.approximate_longitude)));
 renderMapaMusicos();
}
function mostrarMapaVacio(mensaje){
 const canvas=$('mapaMusicosCanvas');if(!canvas)return;
 const empty=node('div',null,'map-empty'),title=node('strong',mensaje);
 const link=button('Ir a Explorar',()=>irVista('explorar','buscar'));link.className='btn map-empty-action';
 empty.append(title,link);canvas.replaceChildren(empty);
}
function renderMapaMusicos(){
 const canvas=$('mapaMusicosCanvas');if(!canvas)return;canvas.replaceChildren();
 if(!mapaMusicos.length){mostrarMapaVacio('¿No encontraste un músico cerca de ti? Prueba con el buscador de Explorar para ampliar tu búsqueda.');return;}
 mapaZoom=1;mapaPanX=0;mapaPanY=0;
 const world=node('div',null,'map-world');canvas.append(world);
 const coords=mapaMusicos.map(m=>({x:Number(m.approximate_longitude),y:Number(m.approximate_latitude)}));
 const minX=Math.min(...coords.map(p=>p.x)),maxX=Math.max(...coords.map(p=>p.x));
 const minY=Math.min(...coords.map(p=>p.y)),maxY=Math.max(...coords.map(p=>p.y));
 const dx=Math.max(maxX-minX,0.025),dy=Math.max(maxY-minY,0.025);
 let posiciones;
 if(ubicacionBusquedaCliente){
  const rad=v=>v*Math.PI/180,centro={x:ubicacionBusquedaCliente.longitude,y:ubicacionBusquedaCliente.latitude};
  const distancias=coords.map(p=>{const dLat=rad(p.y-centro.y),dLon=rad(p.x-centro.x),a=Math.sin(dLat/2)**2+Math.cos(rad(centro.y))*Math.cos(rad(p.y))*Math.sin(dLon/2)**2;return {km:6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a)),angle:Math.atan2(p.x-centro.x,p.y-centro.y)};});
  const maxKm=Math.max(1,...distancias.map(d=>d.km));
  const sun=node('div',null,'map-sun');sun.append(node('span','Tú','map-sun-label'));world.append(sun);
  posiciones=distancias.map(d=>{const radio=18+(d.km/maxKm)*25;return {x:50+Math.sin(d.angle)*radio,y:50-Math.cos(d.angle)*radio};});
 }else posiciones=coords.map(p=>({x:mapaMusicos.length===1?50:12+((p.x-minX)/dx)*76,y:mapaMusicos.length===1?50:12+(1-(p.y-minY)/dy)*76}));
 mapaMusicos.forEach((m,i)=>{
  const profile=catalogo.find(p=>p.id===m.id);if(!profile)return;
  const marker=button('',()=>abrirPerfilPublicoMusico(profile));
  marker.className='map-marker '+(m.availability==='available'?'is-available':m.availability==='emergency_only'?'is-emergency':'is-busy');
  marker.style.left=posiciones[i].x+'%';marker.style.top=posiciones[i].y+'%';marker.setAttribute('aria-label','Abrir perfil de '+m.artist_name);
  const photo=(m.photo_urls||[]).find(url=>urlFoto(url,false));
  if(photo){const img=node('img');img.src=photo;img.alt='';img.loading='lazy';marker.append(img);}else marker.append(node('span',String(m.artist_name||'M').trim().slice(0,1).toUpperCase(),'map-initial'));
  marker.append(node('i',null,'map-status'));world.append(marker);
 });
 transformarMapa();
}
const generosPorCategoria = {
  'Solista': ['Acústico', 'Trova', 'Balada', 'Bolero', 'Romántica'],
  'Rock / Pop': ['Rock', 'Pop', 'Rock en español', 'Rock alternativo', 'Indie', 'Metal'],
  'DJ y electrónica': ['DJ', 'Electrónica', 'House', 'Techno', 'EDM'],
  'Banda y regional': ['Banda sinaloense', 'Banda de viento', 'Duranguense', 'Tierra caliente', 'Grupero', 'Regional mexicano', 'Ranchero', 'Corridos', 'Corridos tumbados'],
  'Salsa y tropical': ['Salsa', 'Cumbia', 'Merengue', 'Sonidero', 'Son cubano', 'Reggae'],
  'Urbano y rap': ['Reguetón', 'Urbano latino', 'Trap', 'Hip-hop / Rap'],
  'Jazz y soul': ['Jazz', 'Blues', 'Funk', 'Disco', 'Soul'],
  'Clásica y coral': ['Clásica', 'Ópera', 'Coral'],
  'Música tradicional': ['Son jarocho', 'Huapango', 'Flamenco', 'World music']
};

function coincideGeneroMusical(musico, filtro) {
  if (!filtro) return true;
  const validos = new Set([filtro, ...(generosPorCategoria[filtro] || [])].map(normalizarBusqueda));
  return (musico.genres || []).some(genero => validos.has(normalizarBusqueda(genero)));
}
let filtroHorario = null;
const ordenPortada = new Map();
$('reordenarCatalogo')?.addEventListener('click', () => {
 ordenPortada.clear();
 render();
});
function prioridadPortada(musico) {
 if (!ordenPortada.has(musico.id)) ordenPortada.set(musico.id, Math.random());
 return ordenPortada.get(musico.id);
}
function render(){
 const reordenar = $('reordenarCatalogo');
 if (reordenar) reordenar.hidden = vista === 'favoritos' || Boolean($('genre').value || $('q').value.trim() || $('zone').value.trim() || $('estadoBusqueda')?.value || filtroHorario);
 const norm = normalizarBusqueda;
 const genero = $('genre').value;
 const q = norm($('q').value), z = norm($('zone').value);
 document.querySelectorAll('[data-category]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.category === genero)));
 $('tituloResultados').textContent = vista === 'favoritos' ? 'Mis favoritos' : genero ? 'Músicos · ' + genero : 'Músicos para tu evento';
 const filas = catalogo.filter(m => {
  if (vista === 'favoritos') {
    return favoritos.has(m.id);
  }

  const coincideTexto =
  !q ||
  norm([m.name, ...m.genres, m.zone].join(' ')).includes(q) ||
  (
    ['solista', 'solistas'].includes(q) &&
    coincideGeneroMusical(m, 'Solista')
  ) ||
  (
    ['rock pop', 'rock / pop', 'rock-pop'].includes(q) &&
    coincideGeneroMusical(m, 'Rock / Pop')
  );

  const coincideGenero =
    coincideGeneroMusical(m, genero);

  const coincideEstado = !$('estadoBusqueda')?.value || entidadDeZona(m.zone)===$('estadoBusqueda').value;
  const zonaPerfil = norm(m.zone);
  const coincideZona =
    !z ||
    zonaPerfil.includes(z);

  return coincideTexto && coincideGenero && coincideEstado && coincideZona && (!filtroHorario || filtroHorario.ids.has(m.id));
});
 if (vista !== 'favoritos' && !genero && !q && !z && !$('estadoBusqueda')?.value) {
  filas.forEach(prioridadPortada);
  filas.sort((a, b) => Number(Boolean(a.demo)) - Number(Boolean(b.demo)) ||
   prioridadPortada(a) - prioridadPortada(b));
 }
 $('musicians').innerHTML = filas.map(m => {
  const foto = m.photoUrls.find(url => urlFoto(url, m.demo));
  const portada = foto
   ? `<img src="${safe(foto)}" alt="${m.demo ? 'Imagen ilustrativa' : safe(m.name)}" loading="lazy" style="width:100%;height:180px;object-fit:cover">`
   : '🎤';
  const favorito = m.demo ? '' : `<button type="button" class="favorite-btn" data-favorite-id="${safe(m.id)}" aria-pressed="${favoritos.has(m.id)}" aria-label="${favoritos.has(m.id)?'Quitar de favoritos':'Guardar en favoritos'}">${favoritos.has(m.id)?'♥':'♡'}</button>`;
  const precio = m.demo ? '' : `<b>${m.price==null?'Precio por confirmar':`Desde ${money(m.price)} <small class="muted">/ ${safe(m.unit)}</small>`}</b>`;
  const solicitar = m.demo ? '' : `<button type="button" data-id="${safe(m.id)}">Solicitar</button>`;
  return `<article class="musician">
   <div class="art">${portada}</div>
   <div class="body">
    <div class="cardheading"><h3>${safe(m.name)}</h3>${favorito}</div>
    <div class="muted">${safe(m.genres.join(' · ')||m.genre)} · ${safe(m.zone)}${m.demo?'':` · Radio ${Number(m.serviceRadiusKm)||20} km`}</div>
    ${m.demo?'':'<div class="stars"><small>Sin reseñas verificadas</small></div>'}
    <p class="muted">${safe(m.bio)}</p>
    <div class="chips"><span class="chip">${safe(m.status)}</span>${m.demo?'':'<span class="chip">Perfil MiMuR</span>'}</div>
    <div class="cardbottom">${precio}<button type="button" data-profile-id="${safe(m.id)}">Ver perfil</button>${solicitar}</div>
   </div>
  </article>`;
 }).join('');
 const aviso = $('avisoCatalogo');
 aviso.hidden = vista === 'favoritos' || (!catalogError && !filas.some(m => m.demo));
 aviso.textContent = catalogError
  ? 'El catálogo de músicos disponibles no pudo cargarse. Puedes explorar los perfiles de demostración.'
  : 'Los perfiles de demostración usan imágenes ilustrativas y están disponibles para explorar.';
 $('empty').hidden = filas.length > 0;
 $('empty').textContent = vista === 'favoritos' ? 'Todavía no tienes artistas guardados.' : 'No se encontraron músicos con estos filtros.';
 document.querySelectorAll('#musicians [data-profile-id]').forEach(b=>b.onclick=()=>abrirPerfilPublicoMusico(catalogo.find(m=>m.id===b.dataset.profileId)));
 document.querySelectorAll('#musicians [data-id]').forEach(b=>b.onclick=()=>openRequest(catalogo.find(m=>m.id===b.dataset.id)));
 document.querySelectorAll('#musicians [data-favorite-id]').forEach(b=>b.onclick=()=>alternarFavorito(b.dataset.favoriteId));
 actualizarBotonFavorito();
}
function actualizarBotonFavorito(){const b=$('perfilPublicoFavorito');if(b&&perfilAbierto)b.textContent=favoritos.has(perfilAbierto)?'♥ Quitar de favoritos':'♡ Guardar en favoritos';}
async function cargarFavoritos(){const e=epoch,u=await getUser();if(e!==epoch)return;if(!u){favoritos.clear();render();return;}const {data,error}=await supabaseClient.from('favorites').select('musician_id').eq('customer_id',u.id);if(e!==epoch||u.id!==sesionId)return;if(error){console.error(error);return;}favoritos=new Set(data.map(f=>f.musician_id));render();}
const favoritosOcupados=new Set();
async function alternarFavorito(id){if(favoritosOcupados.has(id)||perfilesDemostracion.some(perfil=>perfil.id===id))return;favoritosOcupados.add(id);const e=epoch;try{const u=await getUser();if(!u)throw new Error('Inicia sesión para guardar tus favoritos.');if(e!==epoch||u.id!==sesionId)return;const quitar=favoritos.has(id);const {error}=quitar?await supabaseClient.from('favorites').delete().eq('customer_id',u.id).eq('musician_id',id):await supabaseClient.from('favorites').insert({customer_id:u.id,musician_id:id});if(error)throw error;if(e===epoch){quitar?favoritos.delete(id):favoritos.add(id);render();}}catch(error){alert(error.message);}finally{favoritosOcupados.delete(id);}}
function cerrarPerfil(){perfilAbierto=null;if($('perfilPublicoMusico'))$('perfilPublicoMusico').hidden=true;history.replaceState(null,'',location.pathname+location.search);if(vista==='perfil'){vista=retornoPerfil;aplicarVista();render();}}
function httpsUrl(v){try{const u=new URL(v);return u.protocol==='https:'?u:null;}catch{return null;}}
function urlFoto(url, demo) {
 return httpsUrl(url) || (demo && perfilesDemostracion.some(perfil => perfil.photoUrls.includes(url)));
}
function galeriaFotos(galeria,fotos,nombre,demo=false){
 galeria.replaceChildren();fotos=fotos.filter(x=>urlFoto(x,demo));if(!fotos.length)return;
 galeria.append(node('h3','Galería del artista'));const c=node('div',null,'mimur-carrusel'),img=node('img',null,'mimur-carrusel-imagen'),contador=node('span',null,'mimur-carrusel-contador');let i=0;img.alt=demo?'Imagen ilustrativa de '+nombre:'Fotografía de '+nombre;
 const anterior=button('❮',()=>mover(-1)),siguiente=button('❯',()=>mover(1));anterior.className='mimur-carrusel-anterior';siguiente.className='mimur-carrusel-siguiente';anterior.setAttribute('aria-label','Fotografía anterior');siguiente.setAttribute('aria-label','Fotografía siguiente');
 function mostrar(){img.src=fotos[i];contador.textContent=`${i+1} / ${fotos.length}`;if(fotos.length>1){const pre=new Image();pre.src=fotos[(i+1)%fotos.length];}}
 function mover(d){i=(i+d+fotos.length)%fotos.length;mostrar();}anterior.hidden=siguiente.hidden=fotos.length<=1;
 function swipe(el,fn){let x=null;el.addEventListener('touchstart',e=>x=e.changedTouches[0].screenX,{passive:true});el.addEventListener('touchend',e=>{if(x==null)return;const d=e.changedTouches[0].screenX-x;x=null;if(Math.abs(d)>=50)fn(d<0?1:-1);},{passive:true});}
 swipe(c,mover);c.append(img,anterior,siguiente,contador);galeria.append(c);mostrar();img.style.cursor='zoom-in';
 img.onclick=()=>{const visor=node('div',null,'mimur-visor-fotos'),foto=node('img',null,'mimur-visor-imagen'),num=node('span',null,'mimur-visor-numero');let p=i;const old=document.body.style.overflow;const close=()=>{visor.remove();document.body.style.overflow=old;document.removeEventListener('keydown',key);};const moverV=d=>{p=(p+d+fotos.length)%fotos.length;foto.src=fotos[p];num.textContent=`${p+1} / ${fotos.length}`;};const key=e=>{if(e.key==='Escape')close();if(e.key==='ArrowRight')moverV(1);if(e.key==='ArrowLeft')moverV(-1);};const b=button('×',close),a=button('❮',()=>moverV(-1)),s=button('❯',()=>moverV(1));b.className='mimur-visor-cerrar';a.className='mimur-visor-atras';s.className='mimur-visor-adelante';a.hidden=s.hidden=fotos.length<=1;foto.alt='Fotografía ampliada';swipe(foto,moverV);visor.onclick=e=>{if(e.target===visor)close();};visor.append(foto,b,a,s,num);document.body.append(visor);document.body.style.overflow='hidden';document.addEventListener('keydown',key);moverV(0);};
}
function abrirPerfilPublicoMusico(m,scroll=true){if(!m||!$('perfilPublicoMusico'))return;if(vista!=='perfil')retornoPerfil=vista;vista='perfil';perfilAbierto=m.id;aplicarVista();const p=$('perfilPublicoMusico');$('perfilPublicoNombre').textContent=m.name;$('perfilPublicoGenero').textContent=m.genres.join(' · ')||m.genre;$('perfilPublicoBio').textContent=m.bio;$('perfilPublicoZona').textContent=m.zone;$('perfilPublicoPrecio').hidden=Boolean(m.demo);$('perfilPublicoPrecio').textContent=m.price==null?'Precio por confirmar':`Desde ${money(m.price)} / ${m.unit}`;$('perfilPublicoDisponibilidad').textContent=m.status;
 mostrarConsultaAgenda(m);
 let d=$('perfilPublicoDetalles');if(!d){d=node('div');d.id='perfilPublicoDetalles';$('perfilPublicoBio').after(d);}d.replaceChildren();for(const [t,v] of [['Radio de servicio',m.demo?null:`${Number(m.serviceRadiusKm)||20} km`],['Experiencia',m.experience],['Integrantes',m.members],['Equipo',m.equipment],['Servicios',m.services],['Repertorio',m.repertoire]]){if(v&&v.length){const s=node('div');s.append(node('h4',t),node('p',Array.isArray(v)?v.join(' · '):v));d.append(s);}}
 let g=$('perfilPublicoGaleria');if(!g){g=node('div');g.id='perfilPublicoGaleria';d.after(g);}galeriaFotos(g,m.photoUrls,m.name,m.demo);
 const vc=$('perfilPublicoVideo');vc.hidden=Boolean(m.demo);vc.replaceChildren();const urls=(m.videoUrls?.length?m.videoUrls:(m.videoUrl?[m.videoUrl]:[])).slice(0,5);if(!urls.length)vc.textContent='Este músico todavía no ha agregado videos.';for(const raw of urls){const u=httpsUrl(raw);if(!u)continue;let id=null;if(['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname))id=/^\/(shorts|live|embed)\//.test(u.pathname)?u.pathname.split('/')[2]:u.searchParams.get('v');else if(u.hostname==='youtu.be')id=u.pathname.split('/')[1];const wrap=node('div',null,'perfil-video-item');if(id&&/^[\w-]{11}$/.test(id)){const frame=node('iframe');frame.src='https://www.youtube-nocookie.com/embed/'+id;frame.title='Video de '+m.name;frame.loading='lazy';frame.allowFullscreen=true;frame.allow='accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture';frame.style.cssText='width:100%;border:0;border-radius:14px;display:block;margin:auto;aspect-ratio:'+(u.pathname.startsWith('/shorts/')?'9/16;max-width:320px':'16/9');wrap.append(frame);}else if(/\.(mp4|webm|mov)$/i.test(u.pathname)){const video=node('video');video.src=u.href;video.controls=true;video.playsInline=true;video.preload='metadata';video.style.cssText='width:100%;max-height:420px;border-radius:14px';wrap.append(video);}else{const link=node('a','Abrir video de '+m.name);link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';wrap.append(link);}vc.append(wrap);}
 for(const id of ['perfilPublicoFavorito','perfilPublicoSolicitar','perfilPublicoResenas'])$(id).hidden=Boolean(m.demo);
 $('perfilPublicoDemo').hidden=!m.demo;
 actualizarBotonFavorito();$('perfilPublicoFavorito').onclick=()=>alternarFavorito(m.id);$('perfilPublicoCompartir').onclick=async()=>{const url=location.origin+location.pathname+'#musico-'+encodeURIComponent(m.id);try{if(navigator.share)await navigator.share({title:m.name,text:'Conoce este artista en MiMuR',url});else if(navigator.clipboard){await navigator.clipboard.writeText(url);alert('Enlace copiado.');}else prompt('Copia el enlace:',url);}catch(e){if(e.name!=='AbortError')alert('No se pudo compartir.');}};$('perfilPublicoSolicitar').onclick=()=>{cerrarPerfil();openRequest(m);};$('perfilPublicoResenas').textContent='Aún no hay reseñas verificadas para este músico.';p.hidden=false;history.replaceState(null,'','#musico-'+encodeURIComponent(m.id));if(scroll)p.scrollIntoView({behavior:'smooth',block:'start'});
}
$('volverCatalogoMusicos')?.addEventListener('click',()=>{cerrarPerfil();$('musicians').scrollIntoView({behavior:'smooth'});});

function campoAgenda(tipo, titulo, valor = '') {
 const etiqueta = node('label', titulo);
 const campo = node('input');
 campo.type = tipo;
 campo.value = valor;
 campo.required = true;
 etiqueta.append(campo);
 return { etiqueta, campo };
}

function mostrarAgendaMusico(perfil) {
 $('miAgendaMusico')?.remove();
 if (!perfil || SUPABASE_URL !== 'https://hzkaiqurrzqngzanmppg.supabase.co') return;
 const seccion = node('section');
 seccion.id = 'miAgendaMusico';
 const zonaEtiqueta = node('label', 'Zona horaria de tu agenda');
 const zona = selectorHorarioMexico('zonaAgendaMusico');
 zonaEtiqueta.append(zona);
 const inicio = campoAgenda('datetime-local', 'Inicio del bloqueo');
 const fin = campoAgenda('datetime-local', 'Fin del bloqueo');
 const estado = node('p');
 estado.setAttribute('role', 'status');
 const lista = node('div');
 const tabla = () => supabaseClient.from('musician_schedule_blocks');
 async function cargar() {
  const {data, error} = await tabla().select('id,starts_at,ends_at').eq('musician_id', perfil.id)
   .gt('ends_at', new Date().toISOString()).order('starts_at');
  lista.replaceChildren();
  if (error) { estado.textContent = 'No se pudo cargar tu agenda.'; return; }
  if (!data.length) line(lista, 'Sin bloqueos próximos.');
  for (const bloque of data) {
   const fila = node('div');
   line(fila, fechaZona(bloque.starts_at,zona.value) + ' – ' + fechaZona(bloque.ends_at,zona.value));
   const quitar = button('Quitar bloqueo', async () => {
    if (!confirm('¿Quitar este bloqueo de tu agenda? El horario podría volver a aparecer disponible.')) return;
    quitar.disabled = true;
    try {
     const {error} = await tabla().delete().eq('id', bloque.id);
     estado.textContent = error ? 'No se pudo quitar el bloqueo: ' + error.message : 'Bloqueo eliminado.';
     if (!error) await cargar();
    } catch { estado.textContent = 'No se pudo quitar el bloqueo. Intenta de nuevo.'; }
    finally { quitar.disabled = false; }
   });
   fila.append(quitar);
   lista.append(fila);
  }
 }
 const guardar = button('Bloquear horario', async () => {
  if (!inicio.campo.reportValidity() || !fin.campo.reportValidity()) return;
  const [fechaInicio,horaInicio] = inicio.campo.value.split('T');
  const [fechaFin,horaFin] = fin.campo.value.split('T');
  const desde = instanteLocalMexico(fechaInicio,horaInicio,zona.value);
  const hasta = instanteLocalMexico(fechaFin,horaFin,zona.value);
  if (!Number.isFinite(desde.getTime()) || !Number.isFinite(hasta.getTime())) {
   estado.textContent = 'La hora seleccionada no existe o es ambigua por un cambio horario. Elige otra hora.';
   return;
  }
  if (!(hasta > desde && hasta > new Date())) {
   estado.textContent = 'El fin debe ser posterior al inicio y al momento actual.';
   return;
  }
  guardar.disabled = true;
  try {
   const {data:ocupados,error:disponibilidadError} = await supabaseClient.rpc('musician_busy_hours_own',{
    p_from:desde.toISOString(),p_to:hasta.toISOString()
   });
   if(disponibilidadError)throw disponibilidadError;
   if(ocupados?.length){
    estado.textContent='Ese horario coincide con un bloqueo o una contratación existente. Elige otro intervalo.';
    return;
   }
   const {error} = await tabla().insert({musician_id: perfil.id, starts_at: desde.toISOString(), ends_at: hasta.toISOString()});
   if(error)throw error;
   estado.textContent='Horario bloqueado.';
   await cargar();
  } catch(error) {
   estado.textContent='No se pudo bloquear el horario: '+(error?.message||'intenta de nuevo.');
  } finally { guardar.disabled = false; }
 });
 zona.addEventListener('change', cargar);
 seccion.append(node('h3', 'Mi agenda'), zonaEtiqueta, inicio.etiqueta, fin.etiqueta, guardar, estado, lista);
 const eventos = node('div');
 eventos.setAttribute('role', 'status');
 seccion.append(node('h4', 'Próximas contrataciones'), eventos);
 $('panelMusico').append(seccion);
 void cargar();
 void cargarEventosAgenda(perfil.id, eventos);
}

async function cargarEventosAgenda(musicoId, lista) {
 lista.textContent = 'Cargando contrataciones…';
 const {data, error} = await supabaseClient.from('offers')
  .select('bookings!inner(booking_folio,status),event_requests!offers_event_request_id_fkey!inner(event_date,event_timezone,duration_minutes)')
  .eq('musician_id', musicoId)
  .in('bookings.status', ['pending_confirmation', 'confirmed', 'disputed'])
  .gte('event_requests.event_date', new Date().toISOString());
 if (error) { lista.textContent = 'No se pudieron cargar tus contrataciones.'; return; }
 lista.replaceChildren();
 const eventos = data.flatMap(oferta => {
  const evento = one(oferta.event_requests);
  return (Array.isArray(oferta.bookings) ? oferta.bookings : [oferta.bookings])
   .filter(reserva => reserva && evento)
   .map(reserva => ({...reserva, ...evento}));
 }).sort((a, b) => Date.parse(a.event_date) - Date.parse(b.event_date));
 if (!eventos.length) line(lista, 'Sin contrataciones próximas.');
 for (const evento of eventos) {
  const fila = node('div');
  line(fila, fechaZona(evento.event_date,evento.event_timezone) + ' · ' + (estadosReserva[evento.status] || 'En revisión'));
  if (evento.duration_minutes) line(fila, evento.duration_minutes + ' minutos');
  if (evento.booking_folio) line(fila, 'Folio ' + evento.booking_folio);
  lista.append(fila);
 }
}

function instalarFiltroHorario() {
 if (SUPABASE_URL !== 'https://hzkaiqurrzqngzanmppg.supabase.co') return;
 const dia = $('fechaBusqueda');
 const hora = campoAgenda('time', 'Hora local del evento');
 const zonaEtiqueta=node('label','Zona horaria del evento');const zonaFiltro=selectorHorarioMexico('zonaFiltro');zonaEtiqueta.append(zonaFiltro);
 const duracion = campoAgenda('number', 'Duración en minutos', '120');
 duracion.campo.min = '1';
 duracion.campo.max = '1440';
 const panel = node('div', null, 'filtro-horario-panel');
 const estado = node('p');
 estado.setAttribute('role', 'status');
 let revision = 0;
 function limpiar() {
  revision++;
  estado.textContent = '';
  if (filtroHorario) { filtroHorario = null; render(); }
 }
 const aplicar = button('Filtrar por horario', async () => {
  const horario = { fecha: dia.value, hora: hora.campo.value, minutos: Number(duracion.campo.value), zona: zonaFiltro.value };
  const desde = instanteLocalMexico(horario.fecha,horario.hora,horario.zona);
  if (!(desde > new Date()) || !duracion.campo.reportValidity()) {
   estado.textContent = 'Selecciona una fecha y hora futuras y una duración válida.';
   return;
  }
  const hasta = new Date(desde.getTime() + horario.minutos * 60000);
  const solicitud = ++revision;
  aplicar.disabled = true;
  estado.textContent = 'Consultando disponibilidad…';
  try {
   const candidatos = catalogo.filter(m => !m.demo && m.status !== 'Ocupado');
   const ids = new Set();
   for (let i = 0; i < candidatos.length; i += 8) {
    if (solicitud !== revision) return;
    await Promise.all(candidatos.slice(i, i + 8).map(async m => {
     const {data, error} = await supabaseClient.rpc('musician_has_conflict', {
      p_musician_id: m.id, p_from: desde.toISOString(), p_to: hasta.toISOString()
     });
     if (error) throw error;
     if (data === false) ids.add(m.id);
    }));
   }
   if (solicitud !== revision) return;
   filtroHorario = { ids, horario };
   render();
   estado.textContent = 'Se muestran músicos sin bloqueos registrados para el horario indicado.';
  } catch {
   if (solicitud === revision) estado.textContent = 'No se pudo comprobar la disponibilidad. Intenta de nuevo.';
  } finally { aplicar.disabled = false; }
 });
 for (const campo of [dia, hora.campo, duracion.campo, zonaFiltro]) campo.addEventListener('input', limpiar);
 panel.append(hora.etiqueta, zonaEtiqueta, duracion.etiqueta, aplicar, button('Quitar filtro de horario', limpiar), estado);
 dia.closest('label').after(panel);
}

function calendarioDisponibilidad(musico, campoFecha, selectorZona) {
 const zonaActual = () => selectorZona.value || 'America/Mexico_City';
 const fechaHoy = () => new Intl.DateTimeFormat('sv-SE', {timeZone:zonaActual(),year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const tituloMes = new Intl.DateTimeFormat('es-MX', {timeZone:'UTC', year:'numeric', month:'long'});
 const [anioActual, mesActual] = fechaHoy().split('-').map(Number);
 let mes = new Date(Date.UTC(anioActual, mesActual - 1, 1));
 let consulta = 0;
 const panel = node('div');
 panel.className = 'disponibilidad-calendario';
 const aviso = node('p');
 aviso.setAttribute('role', 'status');
 const tabla = node('table');
 tabla.className = 'disponibilidad-calendario-tabla';
 tabla.style.width = '100%';
 const anterior = button('Mes anterior', () => cambiarMes(-1));
 const siguiente = button('Mes siguiente', () => cambiarMes(1));
 function cambiarMes(delta) {
  mes = new Date(Date.UTC(mes.getUTCFullYear(), mes.getUTCMonth() + delta, 1));
  void cargarMes();
 }
 async function cargarMes() {
  const solicitud = ++consulta;
  const inicio = mes.toISOString().slice(0, 10);
  const siguienteMes = new Date(Date.UTC(mes.getUTCFullYear(), mes.getUTCMonth() + 1, 1));
  const fin = siguienteMes.toISOString().slice(0, 10);
  const desdeMes = instanteLocalMexico(inicio,'00:00',zonaActual());
  const hastaMes = instanteLocalMexico(fin,'00:00',zonaActual());
  if (!Number.isFinite(desdeMes.getTime()) || !Number.isFinite(hastaMes.getTime())) {
   aviso.textContent = 'No se pudieron convertir los límites del mes en esta zona horaria.';
   return;
  }
  const hoy = fechaHoy();
  anterior.disabled = inicio <= hoy.slice(0, 7) + '-01';
  tabla.replaceChildren(node('caption', tituloMes.format(mes) + ' · ' + zonaActual()));
  aviso.textContent = 'Consultando horarios del mes…';
  try {
   const {data, error} = await supabaseClient.rpc('musician_busy_dates', {
    p_musician_id: musico.id, p_from: desdeMes.toISOString(), p_to: hastaMes.toISOString(), p_timezone: zonaActual()
   });
   if (solicitud !== consulta) return;
   if (error) throw error;
   const ocupados = new Set(data.map(({busy_date}) => busy_date));
   aviso.textContent = 'El asterisco (*) indica que hay horas ocupadas ese día. Elige una fecha para consultar el horario completo.';
   const cabecera = node('thead');
   const semana = node('tr');
   for (const dia of ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']) {
    const celda = node('th', dia);
    celda.scope = 'col';
    semana.append(celda);
   }
   cabecera.append(semana);
   const cuerpo = node('tbody');
   const desfase = (mes.getUTCDay() + 6) % 7;
   const dias = (siguienteMes - mes) / 86400000;
   for (let i = 0; i < desfase + dias; i += 7) {
    const fila = node('tr');
    for (let columna = 0; columna < 7; columna++) {
     const celda = node('td');
     const dia = i + columna - desfase + 1;
     if (dia >= 1 && dia <= dias) {
      const fechaDia = inicio.slice(0, 8) + String(dia).padStart(2, '0');
      const fechaSiguiente = new Date(Date.UTC(mes.getUTCFullYear(),mes.getUTCMonth(),dia+1)).toISOString().slice(0,10);
      const tieneBloqueos = ocupados.has(fechaDia);
      const elegir = button(String(dia) + (tieneBloqueos ? '*' : ''), () => {
       campoFecha.value = fechaDia + 'T' + (campoFecha.value.slice(11) || '18:00');
       campoFecha.dispatchEvent(new Event('input'));
       campoFecha.focus();
      });
      elegir.disabled = fechaDia < hoy;
      elegir.setAttribute('aria-label', fechaDia + (tieneBloqueos ? ', con horas ocupadas' : ', sin bloqueos registrados'));
      celda.append(elegir);
     }
     fila.append(celda);
    }
    cuerpo.append(fila);
   }
   tabla.append(cabecera, cuerpo);
  } catch {
   if (solicitud === consulta) aviso.textContent = 'No se pudo cargar el mes. Puedes consultar un horario específico abajo.';
  }
 }
 selectorZona.addEventListener('change', () => {
  const [anio,mesActual] = fechaHoy().split('-').map(Number);
  mes = new Date(Date.UTC(anio,mesActual-1,1));
  void cargarMes();
 });
 panel.append(anterior, siguiente, tabla, aviso);
 void cargarMes();
 return panel;
}

function mostrarConsultaAgenda(musico) {
 $('consultaAgendaMusico')?.remove();
 if (musico.demo || SUPABASE_URL !== 'https://hzkaiqurrzqngzanmppg.supabase.co') return;
 const seccion = node('section');
 seccion.id = 'consultaAgendaMusico';
 const zonaEtiqueta = node('label','Zona horaria del evento');
 const zona = selectorHorarioMexico('zonaAgendaConsulta');
 zonaEtiqueta.append(zona);
 const inicio = campoAgenda('datetime-local', 'Fecha y hora del evento');
 const duracion = campoAgenda('number', 'Duración en minutos', '120');
 duracion.campo.min = '1';
 duracion.campo.max = '1440';
 const estado = node('p');
 estado.setAttribute('role', 'status');
 let horarioDisponible;
 let revision = 0;
 const solicitar = button('Solicitar para este horario', () => {
  if (!horarioDisponible) return;
  cerrarPerfil();
  openRequest(musico, horarioDisponible);
 });
 solicitar.hidden = true;
 function limpiarConsulta() {
  revision++;
  horarioDisponible = null;
  solicitar.hidden = true;
  estado.textContent = '';
 }
 const consultar = button('Consultar disponibilidad', async () => {
  if (!inicio.campo.reportValidity() || !duracion.campo.reportValidity()) return;
  limpiarConsulta();
  const solicitud = revision;
  const [fecha,hora] = inicio.campo.value.split('T');
  const minutos = Number(duracion.campo.value);
  const desde = instanteLocalMexico(fecha,hora,zona.value);
  if (!Number.isFinite(desde.getTime())) {
   estado.textContent = 'La hora seleccionada no existe o es ambigua por un cambio horario. Elige otra hora.';
   return;
  }
  const hasta = new Date(desde.getTime() + minutos * 60000);
  if (!(desde > new Date()) || !Number.isInteger(minutos) || minutos < 1 || minutos > 1440) {
   estado.textContent = 'Selecciona una fecha futura y una duración válida.';
   return;
  }
  consultar.disabled = true;
  try {
   const {data, error} = await supabaseClient.rpc('musician_has_conflict', {
    p_musician_id: musico.id, p_from: desde.toISOString(), p_to: hasta.toISOString()
   });
   if (solicitud !== revision) return;
   if (error) throw error;
   if (data === false) {
    horarioDisponible = { fecha, hora, minutos, zona:zona.value };
    solicitar.hidden = false;
   }
   estado.textContent = data
    ? 'Este horario está ocupado.' : 'Sin bloqueos registrados para este horario.';
  } catch {
   if (solicitud === revision) estado.textContent = 'No se pudo consultar el horario.';
  } finally { consultar.disabled = false; }
 });
 inicio.campo.addEventListener('input', limpiarConsulta);
 duracion.campo.addEventListener('input', limpiarConsulta);
 zona.addEventListener('change', limpiarConsulta);
 seccion.append(node('h3', 'Disponibilidad por horario'), zonaEtiqueta, calendarioDisponibilidad(musico, inicio.campo, zona),
  inicio.etiqueta, duracion.etiqueta, consultar, estado, solicitar);
 $('perfilPublicoDisponibilidad').after(seccion);
}

const MP_SANDBOX_APP_ORIGIN = 'https://mimur-pruebas-checkout.stonyheather129.chatgpt.site';
let resultadoVinculacionMP = new URL(location.href).searchParams.get('vinculacion_mp');

function instalarVinculacionMercadoPago(perfil, usuario) {
 const panel = $('panelMusico');
 if (!panel) return;
 let bloque = $('mpSandboxLink');
 if (!bloque) {
  bloque = node('section');
  bloque.id = 'mpSandboxLink';
  bloque.className = 'mp-sandbox-link';
  panel.append(bloque);
 }
 bloque.replaceChildren();
 if (!perfil || !usuario || !perfil.approved || SUPABASE_URL !== 'https://hzkaiqurrzqngzanmppg.supabase.co') {
  bloque.hidden = true;
  return;
 }
 bloque.hidden = false;
 bloque.append(node('h3', 'Cuenta de Mercado Pago'));
 const estado = node('p');
 estado.setAttribute('role', 'status');
 if (resultadoVinculacionMP) {
  const mensajes = {
   vinculada: 'La cuenta de Mercado Pago de prueba quedó vinculada.',
   error: 'Mercado Pago no pudo completar la vinculación. Revisa las credenciales Sandbox.',
   cancelada: 'Cancelaste la vinculación de Mercado Pago.',
   invalida: 'El enlace de vinculación venció o no es válido. Inténtalo de nuevo.',
   no_disponible: 'La vinculación Sandbox aún no está configurada.'
  };
  estado.textContent = mensajes[resultadoVinculacionMP] || 'No se pudo confirmar el estado de la vinculación.';
  resultadoVinculacionMP = null;
  const url = new URL(location.href);
  url.searchParams.delete('vinculacion_mp');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
 }
 const conectar = button('Conectar Mercado Pago (prueba)', async () => {
  conectar.disabled = true;
  estado.textContent = 'Preparando vinculación segura…';
  try {
   if (location.origin !== MP_SANDBOX_APP_ORIGIN) {
    throw new Error('Abre la versión de pruebas autorizada para vincular Mercado Pago.');
   }
   const {data, error} = await supabaseClient.functions.invoke('mimur-vincular-mp-sandbox', {body:{}});
   const destino = data?.authorization_url ? new URL(data.authorization_url) : null;
   if (error || !destino || destino.origin !== 'https://auth.mercadopago.com.mx' ||
       destino.pathname !== '/authorization' || destino.username || destino.password) {
    throw new Error('No se pudo iniciar la vinculación Sandbox.');
   }
   window.location.assign(destino.href);
  } catch (error) {
   estado.textContent = error.message || 'No se pudo iniciar la vinculación Sandbox.';
   conectar.disabled = false;
  }
 });
 if (location.origin !== MP_SANDBOX_APP_ORIGIN) {
  conectar.disabled = true;
  estado.textContent = 'La vinculación está habilitada únicamente desde la URL de pruebas autorizada.';
 } else if (!estado.textContent) {
  estado.textContent = 'Vincula una cuenta de vendedor de prueba para validar OAuth y Split. No se realizarán cobros reales.';
 }
 bloque.append(estado, conectar);
}

let directorioSuplentesCache=[];
let directorioSuplentesPerfilId=null;
const textoComparable=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-MX').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
function distanciaKm(a,b){
 const rad=x=>x*Math.PI/180,lat1=rad(Number(a.latitude)),lat2=rad(Number(b.approximate_latitude)),dLat=lat2-lat1,dLon=rad(Number(b.approximate_longitude)-Number(a.longitude));
 const h=Math.sin(dLat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLon/2)**2;
 return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}
function validarUrlVideoSocial(raw){
 const u=httpsUrl(String(raw||'').trim());if(!u)return false;
 const host=u.hostname.toLowerCase();
 return ['youtube.com','youtu.be','instagram.com','facebook.com','fb.watch','tiktok.com'].some(domain=>host===domain||host.endsWith('.'+domain));
}
function renderMisVideos(urls){
 const cont=$('listaMisVideos');if(!cont)return;cont.replaceChildren();
 if(!urls?.length){cont.append(node('p','Todavía no has agregado videos.','muted'));return;}
 urls.slice(0,5).forEach((url,i)=>{const item=node('div',null,'perfil-video-item');const parsed=httpsUrl(url);if(parsed&&/\.(mp4|webm|mov)$/i.test(parsed.pathname)){const v=node('video');v.src=parsed.href;v.controls=true;v.preload='metadata';v.playsInline=true;v.style.cssText='width:100%;max-width:260px;border-radius:12px';item.append(v);}else{const a=node('a','Video '+(i+1)+' · Abrir enlace');a.href=url;a.target='_blank';a.rel='noopener noreferrer';item.append(a);}cont.append(item);});
}
async function cargarDirectorioSuplentes(perfil,forzar=false){
 if(!perfil?.approved||!perfil.id)return;
 if(!forzar&&directorioSuplentesPerfilId===perfil.id&&directorioSuplentesCache.length)return;
 const estado=$('estadoSuplentes');if(estado)estado.textContent='Buscando músicos suplentes aprobados…';
 const [{data,error},{data:tarifaData,error:tarifaError}]=await Promise.all([
  supabaseClient.rpc('mimur_substitute_directory'),
  supabaseClient.rpc('mimur_substitute_commission_quote',{p_requester_musician_id:perfil.id})
 ]);
 if(error){console.error('Directorio de suplentes:',error);if(estado)estado.textContent='No se pudo cargar el directorio. Verifica que la migración de suplencias esté aplicada.';return;}
 const tarifa=Array.isArray(tarifaData)?tarifaData[0]:tarifaData;
 const tarifaValida=!tarifaError&&tarifa&&Number.isFinite(Number(tarifa.commission_bps));
 const count=tarifaValida?Math.max(0,Number(tarifa.paid_this_month)||0):null;
 const bps=tarifaValida?Number(tarifa.commission_bps):null;
 window.mimurSubstituteCommissionBps=bps;
 const avisoComision=$('comisionSuplencias');
 if(tarifaError)console.warn('No se pudo consultar el nivel de comisión de suplencias:',tarifaError);
 if(avisoComision)avisoComision.textContent=!tarifaValida
  ? 'No se pudo verificar tu tarifa de suplencias. Los importes mostrados no incluirán una comisión estimada hasta recuperar esa información.'
  : 'Llevas '+count+' suplencia(s) pagada(s) este mes. '+(count<3?'Te quedan '+(3-count)+' suplencia(s) gratuitas; desde la cuarta se aplica una comisión del 10%.':'Ya utilizaste tus tres suplencias gratuitas. La comisión vigente es del 10%.')+' El IVA y cualquier costo de procesamiento se mostrarán por separado antes de habilitar el pago.';
 directorioSuplentesPerfilId=perfil.id;directorioSuplentesCache=data||[];renderDirectorioSuplentes(perfil);
}
function renderDirectorioSuplentes(perfil){
 const lista=$('listaMusicosSuplentes'),mapa=$('mapaMusicosSuplentes'),estado=$('estadoSuplentes');if(!lista||!mapa)return;
 const zona=textoComparable($('filtroZonaSuplentes').value),radio=Number($('filtroRadioSuplentes').value)||20,instrumento=textoComparable($('filtroInstrumentoSuplentes')?.value),cancion=textoComparable($('filtroRepertorioSuplentes')?.value);
 const ownCoords=Number.isFinite(Number(perfil.latitude))&&Number.isFinite(Number(perfil.longitude))&&perfil.latitude!=null&&perfil.longitude!=null;
 const repertorioPropio=(perfil.repertoire||[]).map(textoComparable).filter(Boolean);
 const filas=directorioSuplentesCache.map(m=>({...m,distance_km:ownCoords&&m.approximate_latitude!=null&&m.approximate_longitude!=null?distanciaKm(perfil,m):null})).filter(m=>{
  const zonaCoincide=!zona||textoComparable(m.zone).includes(zona)||zona.includes(textoComparable(m.zone));
  const distanciaCoincide=m.distance_km==null||m.distance_km<=radio;
  const instrumentoCoincide=!instrumento||(m.instruments||[]).some(x=>textoComparable(x).includes(instrumento));
  const repertorioCoincide=!cancion||(m.repertoire||[]).some(x=>textoComparable(x).includes(cancion));
  return zonaCoincide&&distanciaCoincide&&instrumentoCoincide&&repertorioCoincide;
 }).sort((a,b)=>(a.distance_km??99999)-(b.distance_km??99999));
 lista.replaceChildren();mapa.replaceChildren();
 if(!filas.length){estado.textContent='No encontramos suplentes con esos filtros. Prueba ampliar el radio o cambiar la zona.';mapa.append(node('div','Sin músicos suplentes para mostrar con estos filtros.','map-empty'));return;}
 estado.textContent=filas.length+' músico(s) suplente(s) encontrados. Las coincidencias de repertorio son orientativas.';
 const points=filas.filter(m=>m.approximate_latitude!=null&&m.approximate_longitude!=null);
 if(points.length){
  const minX=Math.min(...points.map(m=>Number(m.approximate_longitude))),maxX=Math.max(...points.map(m=>Number(m.approximate_longitude))),minY=Math.min(...points.map(m=>Number(m.approximate_latitude))),maxY=Math.max(...points.map(m=>Number(m.approximate_latitude))),dx=Math.max(maxX-minX,.025),dy=Math.max(maxY-minY,.025);
  points.forEach(m=>{const marker=button(String(m.artist_name||'M').trim().slice(0,1).toUpperCase(),()=>{const p=catalogo.find(x=>x.id===m.id);if(p)abrirPerfilPublicoMusico(p);});marker.className='map-marker is-available';marker.style.left=(50+((Number(m.approximate_longitude)-minX)/dx-.5)*76)+'%';marker.style.top=(50+(.5-(Number(m.approximate_latitude)-minY)/dy)*68)+'%';marker.setAttribute('aria-label','Ver suplente '+m.artist_name);mapa.append(marker);});
 }else mapa.append(node('div','Los perfiles encontrados todavía no tienen ubicación pública aproximada.','map-empty'));
 for(const m of filas){
  const card=node('article',null,'musician substitute-card'),body=node('div',null,'body'),heading=node('div',null,'cardheading');
  heading.append(node('h4',m.artist_name));body.append(heading,node('p',(m.genres||[]).join(' · ')+' · '+m.zone,'muted'));if(m.instruments?.length)body.append(node('p','Instrumentos: '+m.instruments.join(', '),'muted'));
  line(body,m.distance_km==null?'Distancia no disponible':m.distance_km.toFixed(1)+' km aprox.');
  const honorarios=Number(m.substitute_fee_mxn)||0,viaticos=Number(m.substitute_travel_fee_mxn)||0,base=honorarios+viaticos,bps=window.mimurSubstituteCommissionBps;
  line(body,'Honorarios: '+money(honorarios));line(body,'Viáticos: '+money(viaticos));
  if(Number.isFinite(bps)){
   const comision=Math.round(base*bps/10000),iva=Math.round(comision*.16),total=base+comision+iva;
   line(body,'Comisión MiMuR ('+(bps/100)+'%): '+money(comision));line(body,'IVA de comisión (16%): '+money(iva));line(body,'Total estimado antes de procesamiento: '+money(total));
   line(body,'Estimación preliminar. La base exacta de la comisión y el cobro se validarán antes de habilitar pagos.','muted');
  }else line(body,'No se pudo verificar la comisión ni calcular un total definitivo.','muted');
  const repertorioCandidato=(m.repertoire||[]).map(textoComparable).filter(Boolean),matches=repertorioPropio.filter(song=>repertorioCandidato.includes(song));
  const pct=repertorioPropio.length?Math.round(matches.length/repertorioPropio.length*100):null,compat=node('div',null,'repertoire-compatibility');
  compat.append(node('strong',pct==null?'Agrega tu repertorio para comparar':'Compatibilidad de repertorio: '+pct+'%'));
  if(pct!=null){
   const track=node('div',null,'compatibility-track'),fill=node('span');fill.style.width=pct+'%';track.append(fill);compat.append(track);
   const songs=node('div',null,'repertoire-match-list');
   for(const song of repertorioPropio){const original=(perfil.repertoire||[]).find(x=>textoComparable(x)===song)||song;const ok=matches.includes(song);songs.append(node('span',(ok?'✓ ':'× ')+original,ok?'repertoire-match':'repertoire-miss'));}
   compat.append(songs);
  }else compat.append(node('small','Registra canciones en tu perfil para obtener una comparación.','muted'));
  body.append(compat);
  const p=catalogo.find(x=>x.id===m.id);if(p)body.append(button('Ver perfil',()=>abrirPerfilPublicoMusico(p)));
  const locked=button('Solicitudes y chat: pago protegido en preparación',()=>{estado.textContent='Las solicitudes y el chat se habilitarán cuando Mercado Pago permita confirmar y respaldar el pago de la suplencia.'});locked.className='secondary';body.append(locked);
  card.append(body);lista.append(card);
 }
}
$('actualizarSuplentes')?.addEventListener('click',async()=>{const u=await getUser();if(!u)return;const {data:p,error}=await supabaseClient.from('musicians').select('*').eq('user_id',u.id).maybeSingle();if(error||!p){$('estadoSuplentes').textContent='No se pudo validar tu perfil de músico.';return;}await cargarDirectorioSuplentes(p,true);});
$('filtroZonaSuplentes')?.addEventListener('input',async()=>{const u=await getUser();if(!u)return;const {data:p}=await supabaseClient.from('musicians').select('id,latitude,longitude,repertoire,approved').eq('user_id',u.id).maybeSingle();if(p?.approved)renderDirectorioSuplentes(p);});
for(const id of ['filtroInstrumentoSuplentes','filtroRepertorioSuplentes'])$(id)?.addEventListener('input',async()=>{const u=await getUser();if(!u)return;const {data:p}=await supabaseClient.from('musicians').select('id,latitude,longitude,repertoire,approved').eq('user_id',u.id).maybeSingle();if(p?.approved)renderDirectorioSuplentes(p);});
$('filtroRadioSuplentes')?.addEventListener('change',async()=>{const u=await getUser();if(!u)return;const {data:p}=await supabaseClient.from('musicians').select('id,latitude,longitude,repertoire,approved').eq('user_id',u.id).maybeSingle();if(p?.approved)renderDirectorioSuplentes(p);});
function actualizarPanelMusico(perfil, usuario) {
 instalarVinculacionMercadoPago(perfil, usuario);
 const tienePerfil = Boolean(perfil && usuario);
 if ($('navHueso')) $('navHueso').hidden = !(perfil?.approved && usuario);
 if (perfil?.approved && usuario) { $('filtroZonaSuplentes').value ||= perfil.zone || ''; void cargarDirectorioSuplentes(perfil); } else { $('listaMusicosSuplentes').replaceChildren(); $('mapaMusicosSuplentes').replaceChildren(node('div',tienePerfil?'Tu perfil de músico todavía está pendiente de aprobación. El hueso se activará cuando sea aprobado.':'Inicia sesión con un perfil de músico para acceder a Hueso.','map-empty')); $('estadoSuplentes').textContent=tienePerfil?'Tu perfil debe ser aprobado para buscar músicos suplentes.':'Hueso está disponible únicamente para cuentas con perfil de músico.'; }
 mostrarAgendaMusico(usuario ? perfil : null);
 $('panelMusico').hidden = !tienePerfil;
 $('accountArtistAction').textContent = tienePerfil ? 'Ver o editar mi perfil artístico' : 'Crear perfil artístico';
 if (tienePerfil) {
  const estadoRevision = perfil.approved ? 'Publicado en Descubrir' : ({pending:'En revisión',needs_changes:'Requiere correcciones',rejected:'Rechazado'})[perfil.review_status] || 'En revisión';
  $('estadoPerfilMusico').textContent = `${perfil.artist_name} · ${estadoRevision}`;
 }
}
async function cargarMiPerfilMusico(){const e=epoch,u=await getUser(),f=$('lead'),msg=$('leadMsg');if(e!==epoch)return;if(!u){actualizarPanelMusico(null,null);return;}const {data:p,error}=await supabaseClient.from('musicians').select('*').eq('user_id',u.id).maybeSingle();if(e!==epoch||u.id!==sesionId)return;if(error||!p){msg.textContent=error?'No se pudo cargar tu perfil.':'Todavía no tienes un perfil de músico.';actualizarPanelMusico(null,u);return;}const campos={name:p.artist_name,phone:p.phone,zone:p.zone,genre:p.genres?.[0],video:p.video_url,eventPrice:p.event_price_mxn??p.minimum_price_mxn,hourlyPrice:p.hourly_price_mxn,contractMode:(p.pricing_notes||'').match(/^Modalidad: (contrato|libre)(?:\r?\n|$)/)?.[1]||'',pricingNotes:(p.pricing_notes||'').replace(/^Modalidad: (?:contrato|libre)\r?\n?/,'').trim(),bio:p.bio,experience:p.experience,instruments:p.instruments,repertoire:p.repertoire,members:p.members,equipment:p.equipment,services:p.services,photo_urls:p.photo_urls,serviceRadiusKm:p.service_radius_km??20,latitude:p.latitude,longitude:p.longitude,video:p.video_url||(p.video_urls||[])[0]||'',videoGalleryUrls:(p.video_urls||[]).filter(url=>url!==(p.video_url||(p.video_urls||[])[0])).join('\n')};for(const [k,v] of Object.entries(campos))if(f.elements[k])f.elements[k].value=Array.isArray(v)?v.join('\n'):v??'';mostrarEstadoUbicacion(p.latitude,p.longitude,p.latitude&&p.longitude?'Ubicación base guardada. Puedes cambiarla en el mapa.':'Todavía no has seleccionado una ubicación base.');sincronizarEstadoZona(f,'zone','estadoMusico');f.elements.emergency.checked=p.emergency_opt_in===true;f.elements.offersSubstitutions.checked=p.offers_substitutions===true;f.elements.substituteFee.value=p.substitute_fee_mxn??'';f.elements.substituteTravelFee.value=p.substitute_travel_fee_mxn??0;renderMisVideos(p.video_urls?.length?p.video_urls:(p.video_url?[p.video_url]:[]));
 const lista=$('listaMisFotos');if(lista){lista.replaceChildren();for(const url of p.photo_urls||[]){const c=node('div'),img=node('img');img.src=url;img.alt='Fotografía del músico';img.loading='lazy';img.style.cssText='width:130px;height:130px;object-fit:cover;border-radius:12px';c.style.cssText='display:inline-flex;flex-direction:column;gap:8px;margin:8px';const b=button('Eliminar foto',async()=>{if(!confirm('¿Eliminar esta fotografía?'))return;b.disabled=true;try{const actual=await getUser();if(actual?.id!==u.id||e!==epoch)throw new Error('La sesión cambió.');const {data:actualPerfil,error:err}=await supabaseClient.from('musicians').select('photo_urls').eq('user_id',u.id).single();if(err)throw err;const {error}=await supabaseClient.from('musicians').update({photo_urls:(actualPerfil.photo_urls||[]).filter(x=>x!==url)}).eq('user_id',u.id);if(error)throw error;const parsed=httpsUrl(url),prefix='/storage/v1/object/public/musician-photos/';if(parsed?.origin===new URL(SUPABASE_URL).origin&&parsed.pathname.startsWith(prefix)){const path=decodeURIComponent(parsed.pathname.slice(prefix.length));if(path.startsWith(u.id+'/')){const {error}=await supabaseClient.storage.from('musician-photos').remove([path]);if(error)console.warn('Archivo no eliminado',error);}}await cargarMiPerfilMusico();await cargarMusicosAprobados();}catch(error){alert(error.message);}finally{b.disabled=false;}});c.append(img,b);lista.append(c);}}
 const estadosRevision={approved:'Tu perfil está aprobado y publicado.',pending:'Tu perfil está en revisión. La aprobación requiere validación administrativa.',needs_changes:'Tu perfil necesita correcciones.',rejected:'Tu perfil fue rechazado.'};msg.textContent=estadosRevision[p.review_status]||(p.approved?'Tu perfil está aprobado.':'Tu perfil está pendiente de aprobación.');if(p.review_note)msg.textContent+=' Motivo: '+p.review_note;actualizarPanelMusico(p,u);
}
$('lead').onsubmit=async e=>{
 e.preventDefault();
 const f=e.currentTarget,b=f.querySelector('[type="submit"]'),msg=$('leadMsg');
 if(b?.disabled||!f.reportValidity())return;
 if(b)b.disabled=true;
 let subidos=[],guardado=false;
 try{
  const u=await getUser();if(!u)throw new Error('Inicia sesión en Mi cuenta.');
  const d=Object.fromEntries(new FormData(f));
  const lista=v=>String(v||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const tarifa=(v,min=10)=>{if(v==null||String(v).trim()==='')return null;const n=Number(v);if(!Number.isInteger(n)||n<min||n>1000000)throw new Error('Las tarifas deben ser importes enteros válidos de hasta $1,000,000 MXN.');return n;};
  const event=tarifa(d.eventPrice),hour=tarifa(d.hourlyPrice),ubicacion=leerCoordenadas(d.latitude,d.longitude,'tu ubicación');
  const offersSubstitutions=f.elements.offersSubstitutions.checked;
  const substituteFee=offersSubstitutions?tarifa(d.substituteFee,1):null;
  const substituteTravelFee=offersSubstitutions?(tarifa(d.substituteTravelFee,0)??0):0;
  if(offersSubstitutions&&!substituteFee)throw new Error('Indica tus honorarios por suplencia para activar esta opción.');
  const {data:p,error}=await supabaseClient.from('musicians').select('id,photo_urls,video_urls,video_url').eq('user_id',u.id).maybeSingle();if(error)throw error;
  const archivos=Array.from(f.elements.photo_files?.files||[]);
  if(archivos.length>10)throw new Error('Máximo 10 fotografías por vez.');
  for(const a of archivos)if(!a.type.startsWith('image/')||a.size>10*1024*1024)throw new Error('Solo imágenes de hasta 10 MB.');
  const fotos=[...(p?.photo_urls||[])];
  for(const a of archivos){
   const path=u.id+'/'+crypto.randomUUID()+'-'+a.name.replace(/[^a-zA-Z0-9._-]/g,'_');
   const {error}=await supabaseClient.storage.from('musician-photos').upload(path,a,{contentType:a.type,upsert:false});if(error)throw error;
   subidos.push(path);fotos.push(supabaseClient.storage.from('musician-photos').getPublicUrl(path).data.publicUrl);
  }
  const principal=String(d.video||'').trim();
  if(!principal)throw new Error('El video principal es obligatorio para publicar tu perfil.');
  if(!validarUrlVideoSocial(principal))throw new Error('El video principal debe ser un enlace HTTPS público de YouTube, Instagram, Facebook o TikTok.');
  const adicionales=String(d.videoGalleryUrls||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(adicionales.length>4)throw new Error('Puedes agregar hasta cuatro videos adicionales, además del video principal.');
  for(const enlace of adicionales)if(!validarUrlVideoSocial(enlace))throw new Error('Cada video adicional debe ser un enlace HTTPS válido de YouTube, Instagram, Facebook o TikTok.');
  const videos=[...new Set([principal,...adicionales])];
  const perfil={
   artist_name:d.name.trim(),phone:d.phone.trim(),genres:[d.genre],zone:zonaNacional(d.zone,d.estadoMusico),
   video_url:principal,video_urls:videos,
   bio:(d.bio||'').trim(),experience:(d.experience||'').trim(),instruments:lista(d.instruments).slice(0,20),repertoire:lista(d.repertoire),members:lista(d.members),
   equipment:(d.equipment||'').trim(),services:lista(d.services),event_price_mxn:event,hourly_price_mxn:hour,
   minimum_price_mxn:event,service_radius_km:Number(d.serviceRadiusKm),latitude:ubicacion.latitude,longitude:ubicacion.longitude,
   pricing_notes:[d.contractMode?'Modalidad: '+d.contractMode:'',(d.pricingNotes||'').trim()].filter(Boolean).join('\n'),emergency_opt_in:f.elements.emergency.checked,
   photo_urls:fotos,offers_substitutions:offersSubstitutions,substitute_fee_mxn:substituteFee,substitute_travel_fee_mxn:substituteTravelFee
  };
  msg.textContent='Guardando perfil...';
  const r=await (p?supabaseClient.from('musicians').update(perfil).eq('user_id',u.id):supabaseClient.from('musicians').insert({...perfil,user_id:u.id})).select('id,approved,review_status').single();
  if(r.error)throw r.error;guardado=true;
  if(f.elements.photo_files)f.elements.photo_files.value='';
  await cargarMiPerfilMusico();await cargarMusicosAprobados();
  msg.textContent=r.data?.approved?'Perfil actualizado. Tu aprobación se mantiene.':'Perfil guardado y enviado a revisión. La aprobación no es automática.';
 }catch(error){
  if(!guardado&&subidos.length)await supabaseClient.storage.from('musician-photos').remove(subidos);
  msg.textContent='Error al guardar: '+error.message;
 }finally{if(b)b.disabled=false;}
};
function openRequest(m, horario = filtroHorario?.ids.has(m?.id) ? filtroHorario.horario : null) {
 if (!m || m.demo) return;
 $('requestTitle').textContent = 'Solicitar músicos compatibles con ' + m.genre;
 const f = $('requestForm');
 f.elements.musicianId.value = m.id;
 $('requestMsg').textContent = 'La solicitud se distribuirá por género y zona; no es exclusiva de este artista.';
 if (horario) {
  f.elements.date.value = horario.fecha;
  f.elements.eventTime.value = horario.hora;
  f.elements.zonaHorariaEvento.value = horario.zona || 'America/Mexico_City';
  const minutos = String(horario.minutos);
  const duracionPredefinida = Array.from(selectorDuracion.options).some(opcion => opcion.value === minutos);
  selectorDuracion.value = duracionPredefinida ? minutos : 'custom';
  campoDuracion.value = duracionPredefinida ? '' : minutos;
  actualizarHorarioEvento();
 } else if (!f.elements.date.value) {
  f.elements.date.value = $('fechaBusqueda').value;
 }
 if (!f.elements.budget.value) f.elements.budget.value = $('presupuestoBusqueda').value;
 if (!f.elements.eventZone.value) f.elements.eventZone.value = $('zone').value || m.zone; sincronizarEstadoZona(f,'eventZone','estadoEvento');
 $('request').showModal();
}
$('close').onclick=()=>$('request').close();
const formularioEvento=$('requestForm');
const etiquetaZonaEvento=node('label','Zona horaria del evento *');const zonaEvento=selectorHorarioMexico('zonaHorariaEvento');etiquetaZonaEvento.append(zonaEvento);
formularioEvento.elements.eventTime.closest('label').after(etiquetaZonaEvento);
formularioEvento.elements.eventTime.closest('label').querySelector('small').textContent='Selecciona la hora local y la zona horaria del evento.';
const selectorDuracion=$('eventDuration'),contenedorDuracion=$('customDurationContainer'),campoDuracion=$('customDuration'),resumenHorario=$('eventTimeSummary');
for (const campo of [formularioEvento.elements.budget, $('presupuestoBusqueda')]) {
 campo.type = 'text';
 campo.inputMode = 'numeric';
}

function leerPresupuesto(valor) {
 const texto = valor.trim();
 if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(texto)) return null;
 const pesos = Number(texto.replaceAll(',', ''));
 return Number.isInteger(pesos) && pesos >= 1 && pesos <= 2147483647 ? pesos : null;
}

const numerosHastaVeintinueve = [
 'cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve',
 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete',
 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés',
 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'
];
const decenas = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const centenas = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos',
 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function pesosEnLetras(cantidad) {
 function grupo(numero) {
  if (numero < 30) return numerosHastaVeintinueve[numero];
  if (numero < 100) {
   const unidad = numero % 10;
   return decenas[Math.floor(numero / 10)] + (unidad ? ' y ' + grupo(unidad) : '');
  }
  if (numero === 100) return 'cien';
  const resto = numero % 100;
  return centenas[Math.floor(numero / 100)] + (resto ? ' ' + grupo(resto) : '');
 }
 const anteSustantivo = texto => texto.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');
 function miles(numero) {
  if (numero < 1000) return grupo(numero);
  const millares = Math.floor(numero / 1000);
  const resto = numero % 1000;
  return (millares === 1 ? 'mil' : anteSustantivo(grupo(millares)) + ' mil') +
   (resto ? ' ' + grupo(resto) : '');
 }
 if (cantidad < 1000000) return anteSustantivo(miles(cantidad)) + (cantidad === 1 ? ' peso' : ' pesos');
 const millones = Math.floor(cantidad / 1000000);
 const resto = cantidad % 1000000;
 const encabezado = millones === 1 ? 'un millón' : anteSustantivo(miles(millones)) + ' millones';
 return encabezado + (resto ? ' ' + anteSustantivo(miles(resto)) + ' pesos' : ' de pesos');
}

function obtenerDuracionEvento(){return Number(selectorDuracion.value==='custom'?campoDuracion.value:selectorDuracion.value);}
function actualizarHorarioEvento(){const custom=selectorDuracion.value==='custom';contenedorDuracion.hidden=!custom;campoDuracion.disabled=!custom;campoDuracion.required=custom;const h=formularioEvento.elements.eventTime.value,d=obtenerDuracionEvento();if(!h||!Number.isInteger(d)||d<1||d>1440){resumenHorario.textContent='';return;}const [a,b]=h.split(':').map(Number),fin=a*60+b+d;resumenHorario.textContent=`Inicio: ${h} · Finalización: ${String(Math.floor(fin/60)%24).padStart(2,'0')}:${String(fin%60).padStart(2,'0')}${fin>=1440?' (día siguiente)':''} · Duración: ${d} minutos`;resumenHorario.style.color='var(--accent)';}
selectorDuracion.addEventListener('change',actualizarHorarioEvento);campoDuracion.addEventListener('input',actualizarHorarioEvento);formularioEvento.elements.eventTime.addEventListener('input',actualizarHorarioEvento);formularioEvento.addEventListener('reset',()=>setTimeout(actualizarHorarioEvento,0));actualizarHorarioEvento();
formularioEvento.onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('[type="submit"]'),msg=$('requestMsg');if(b?.disabled||!f.reportValidity())return;if(b)b.disabled=true;try{const u=await getUser();if(!u)throw new Error('Inicia sesión para enviar una solicitud.');const d=Object.fromEntries(new FormData(f)),dt=instanteLocalMexico(d.date,d.eventTime,d.zonaHorariaEvento),dur=obtenerDuracionEvento(),pres=leerPresupuesto(d.budget),m=catalogo.find(x=>x.id===d.musicianId);if(!m)throw new Error('No se encontró el músico seleccionado.');if(!Number.isFinite(dt.getTime())||dt.getTime()<=Date.now())throw new Error('Selecciona una fecha futura.');if(!Number.isInteger(dur)||dur<1||dur>1440)throw new Error('Duración válida: 1 a 1440 minutos.');const ubicacionEvento=leerCoordenadas(d.eventLatitude,d.eventLongitude,'el recinto');if(pres===null){f.elements.budget.focus();throw new Error('Ingresa un presupuesto válido en pesos enteros, por ejemplo 3300 o 3,300.');}if(!confirm('Confirma tu presupuesto máximo\n\n'+money(pres)+' ('+pesosEnLetras(pres)+(pres===1?' mexicano':' mexicanos')+')\n\nEste monto es tu presupuesto máximo, no un cargo. La cotización final incluirá los costos aplicables y no superará este presupuesto. ¿Enviar solicitud?')){f.elements.budget.focus();return;}if (SUPABASE_URL === 'https://hzkaiqurrzqngzanmppg.supabase.co') {
 msg.textContent = 'Verificando el horario del músico…';
 const {data: ocupados, error: errorHorario} = await supabaseClient.rpc('musician_has_conflict', {
  p_musician_id: m.id,
  p_from: dt.toISOString(),
  p_to: new Date(dt.getTime() + dur * 60000).toISOString()
 });
 if (errorHorario) throw new Error('No se pudo verificar el horario. Intenta enviar la solicitud de nuevo.');
 if (ocupados && !confirm('El músico que consultaste tiene horas ocupadas durante ese evento. ¿Enviar la solicitud a músicos compatibles de todos modos?')) {
  msg.textContent = 'Puedes cambiar la fecha, la hora o la duración y volver a intentar.';
  f.elements.eventTime.focus();
  return;
 }
}
msg.textContent='Enviando solicitud...';const {data,error}=await supabaseClient.from('event_requests').insert({customer_id:u.id,customer_name:d.customer.trim(),customer_phone:d.phone.trim(),event_type:'Contratación musical',event_date:dt.toISOString(),event_timezone:d.zonaHorariaEvento,latitude:ubicacionEvento.latitude,longitude:ubicacionEvento.longitude,duration_minutes:dur,zone:zonaNacional(d.eventZone,d.estadoEvento),genre:m.genre,budget_mxn:pres,budget_includes_all_costs:true,details:d.details.trim()||null,status:'open'}).select('id').single();if(error)throw error;f.reset();const r=await supabaseClient.rpc('distribuir_solicitud_musical',{p_event_request_id:data.id});if(r.error){msg.textContent='Solicitud guardada, pero no distribuida: '+r.error.message+' Puedes reintentar desde Mis contrataciones.';await cargarContratacionesCliente();return;}msg.textContent=r.data>0?`¡Solicitud publicada! ${r.data} músico(s) compatible(s).`:'Solicitud guardada. No hay músicos compatibles por ahora.';await cargarContratacionesCliente();setTimeout(()=>{if($('request').open){$('request').close();irVista('solicitudes');}},3000);}catch(error){msg.textContent=error.message;}finally{if(b)b.disabled=false;}};
function renderReservaCliente(contenedor, reserva, fechaEvento, zonaEvento) {
 line(contenedor, 'Folio de reserva: ' + (reserva.booking_folio || 'Pendiente de consultar'));
 line(contenedor, estadosReserva[reserva.status] || reserva.status);

 if (reserva.status === 'pending_confirmation' && reserva.payment_deadline_at) {
  line(contenedor, 'Fecha límite de pago: ' + fechaZona(reserva.payment_deadline_at, zonaEvento) + ' (' + (zonaEvento || 'America/Mexico_City') + ')');
  if (plazoPagoTerminado(reserva)) {
   const pagoEnProceso = reserva.booking_payments?.some(pago => pago.status === 'processing');
   line(contenedor, pagoEnProceso
    ? 'Terminó el plazo para iniciar el pago. MiMuR aún está verificando el pago en proceso.'
    : 'Terminó el plazo para iniciar el pago. El estado de la reserva se actualizará cuando MiMuR la revise.');
  }
 }

 contenedor.append(panelPagos(reserva, fechaEvento, zonaEvento));
}

function plazoPagoTerminado(reserva) {
 return Boolean(reserva.payment_deadline_at) && Date.parse(reserva.payment_deadline_at) <= Date.now();
}

function panelPagos(reserva, fechaEvento, zonaEvento){
 const panel=node('div',null,'resumen-pagos-mimur');
 panel.append(node('h4','Resumen de pagos MiMuR'));
 line(panel,'Total contratado: '+money(reserva.agreed_total_mxn));
 
 const pagos=reserva.booking_payments||[];
 const anticipo=pagos.find(pago=>pago.payment_type==='deposit');
 const saldo=pagos.find(pago=>pago.payment_type==='balance');
 const urgente=reserva.payment_mode==='urgent';
 line(panel,(urgente?'Pago único (100 %): ':'Anticipo: ')+(anticipo?money(anticipo.amount_mxn):'No preparado'));
 if(anticipo)line(panel,'Estado: '+(estadosPago[anticipo.status]||anticipo.status));
 const vencimiento=reserva.payment_deadline_at;
 if(reserva.status==='pending_confirmation'&&anticipo?.status==='pending'&&vencimiento){
  line(panel,(new Date(vencimiento).getTime()<=Date.now()?'Plazo de pago vencido: ':'Fecha límite de pago: ')+fechaZona(vencimiento,zonaEvento)+' ('+(zonaEvento||'America/Mexico_City')+')');
 }
 if(!urgente){
  line(panel,'Saldo restante: '+(saldo?money(saldo.amount_mxn):'No preparado'));
  if(saldo)line(panel,'Estado del saldo: '+(estadosPago[saldo.status]||saldo.status));
 }
 if (SUPABASE_URL !== 'https://hzkaiqurrzqngzanmppg.supabase.co') {
  if (reserva.status === 'pending_confirmation' && !plazoPagoTerminado(reserva)) {
   panel.append(node('small', 'El pago en línea estará disponible próximamente. No realices transferencias fuera de MiMuR.'));
  }
  return panel;
 }
 const pagarSaldo = reserva.status === 'confirmed' && reserva.payment_mode === 'normal' && anticipo?.status === 'paid';
 const pago = pagarSaldo ? saldo : anticipo;
 const limite = pagarSaldo ? Date.parse(fechaEvento) - 72 * 3600000 : Date.parse(vencimiento);
 const plazoVencido = limite <= Date.now();
 if (pagarSaldo && Number.isFinite(limite) && ['pending', 'processing', 'expired'].includes(pago?.status)) {
  const etiqueta = plazoVencido ? 'Plazo del saldo vencido: ' : 'Fecha límite del saldo: ';
  line(panel, etiqueta + fechaZona(new Date(limite), zonaEvento) + ' (' + (zonaEvento || 'America/Mexico_City') + ')');
 }
 if ((!pagarSaldo && reserva.status !== 'pending_confirmation') ||
     !['pending', 'processing'].includes(pago?.status) || !Number.isFinite(limite) || plazoVencido) return panel;
 line(panel, 'Medio de pago: Mercado Pago. Al continuar se abrirá Checkout Pro en modo de prueba.');
 const mensaje = node('p');
 mensaje.setAttribute('role', 'status');
 const etiquetaPago = pago.status === 'processing' ? 'Retomar en Mercado Pago' :
  pagarSaldo ? 'Pagar saldo con Mercado Pago' : urgente ? 'Pagar con Mercado Pago' : 'Pagar anticipo con Mercado Pago';
 const pagar = button(etiquetaPago, async () => {
  pagar.disabled = true;
  mensaje.textContent = 'Abriendo Mercado Pago en modo de prueba…';
  try {
   const { data, error } = await supabaseClient.functions.invoke('mimur-crear-orden-sandbox', {
    body: { booking_id: reserva.id, payment_type: pago.payment_type }
   });
   const checkout = data?.checkout_url && new URL(data.checkout_url);
   if (error || data?.mode !== 'sandbox' || !checkout ||
       !['https://sandbox.mercadopago.com', 'https://sandbox.mercadopago.com.mx'].includes(checkout.origin) ||
       checkout.username || checkout.password) {
    throw new Error('Checkout de prueba no disponible.');
   }
   window.location.assign(checkout.href);
  } catch {
   pagar.disabled = false;
   mensaje.textContent = 'No se pudo abrir el pago de prueba. Actualiza la contratación para revisar su estado.';
  }
 });
 panel.append(pagar, mensaje);
 return panel;
}
async function cargarContratacionesCliente(){const lista=$('listaContratacionesCliente'),estado=$('estadoContratacionesCliente'),e=epoch;if(!lista||!estado)return;const u=await getUser();if(e!==epoch)return;lista.replaceChildren();if(!u){estado.textContent='Inicia sesión para consultar tus contrataciones.';return;}estado.textContent='Cargando tus solicitudes...';const {data,error}=await supabaseClient.from('event_requests').select('id,event_type,event_date,event_timezone,zone,genre,duration_minutes,budget_mxn,budget_includes_all_costs,status,created_at,offers(id,status,musician_id,musician_price_mxn,customer_total_mxn,commission_bps,commission_vat_bps,travel_fee_mxn,commission_vat_mxn,quoted_total_mxn,pricing_model),bookings(id,booking_folio,payment_deadline_at,accepted_offer_id,agreed_total_mxn,status,payment_mode,commission_mxn,musician_payout_mxn,musician_fee_mxn,travel_fee_mxn,commission_vat_mxn,commission_bps,commission_vat_bps,pricing_model,booking_payments(id,payment_type,amount_mxn,status,paid_at))').eq('customer_id',u.id).order('created_at',{ascending:false});if(e!==epoch||u.id!==sesionId)return;if(error){estado.textContent='No se pudieron cargar tus solicitudes: '+error.message;return;}const ids=[...new Set(data.flatMap(s=>(s.offers||[]).map(o=>o.musician_id)))];let nombres=new Map();if(ids.length){const r=await supabaseClient.from('musicians_catalog').select('id,artist_name').in('id',ids);if(!r.error)nombres=new Map(r.data.map(m=>[m.id,m.artist_name]));}if(e!==epoch)return;estado.textContent=data.length?`Tienes ${data.length} solicitud(es).`:'Todavía no has realizado solicitudes.';for(const s of data){const c=node('article',null,'oferta-musico-card');c.append(node('h3',s.event_type));line(c,'Fecha: '+fechaZona(s.event_date,s.event_timezone));line(c,'Zona horaria del evento: '+(s.event_timezone||'America/Mexico_City'));line(c,'Zona: '+s.zone);line(c,'Género: '+s.genre);line(c,'Duración: '+(s.duration_minutes==null?'No especificada':s.duration_minutes+' minutos'));line(c,'Presupuesto: '+money(s.budget_mxn));line(c,'Estado: '+(estadosSolicitud[s.status]||s.status));c.append(node('h4','Cotizaciones de músicos'));if(!s.offers?.length){
line(c,'Todavía no hay ofertas.');
if(['open','matching','offers_received'].includes(s.status)&&new Date(s.event_date)>new Date()){
const reintentar=button('Buscar músicos de nuevo',async()=>{
if(e!==epoch)return;
reintentar.disabled=true;
try{
const resultado=await supabaseClient.rpc('distribuir_solicitud_musical',{p_event_request_id:s.id});
if(resultado.error)throw resultado.error;
await cargarContratacionesCliente();
alert(resultado.data>0?'Solicitud distribuida a '+resultado.data+' músico(s).':'Por ahora no hay músicos compatibles nuevos. Puedes volver a intentar más tarde.');
}catch(error){alert('No se pudo buscar músicos: '+error.message);reintentar.disabled=false;}
});
c.append(reintentar);
}
}for(const o of s.offers||[]){const div=node('div',null,'cotizacion-cliente'),nombre=nombres.get(o.musician_id)||'Artista MiMuR';line(div,'Músico: '+nombre);line(div,'Estado: '+(estadosOferta[o.status]||o.status));const totalOferta=o.pricing_model==='v2'?o.quoted_total_mxn:o.customer_total_mxn;if(totalOferta!=null&&['accepted','expired'].includes(o.status)){div.append(node('strong','Precio final de la contratación: '+money(totalOferta)));line(div,'Importe final con los costos aplicables incluidos.');if(SUPABASE_URL==='https://hzkaiqurrzqngzanmppg.supabase.co')line(div,'Al confirmar podrás pagar en Mercado Pago desde esta contratación.');}
const r=(Array.isArray(s.bookings)?s.bookings:s.bookings?[s.bookings]:[]).find(x=>x.accepted_offer_id===o.id);
if(r){renderReservaCliente(div,r,s.event_date,s.event_timezone);}else if(o.status==='accepted'&&totalOferta!=null&&['open','matching','offers_received'].includes(s.status)&&new Date(s.event_date)>new Date()&&nombres.has(o.musician_id)){const b=button('Confirmar contratación',async()=>{if(e!==epoch||!confirm(`CONFIRMAR CONTRATACIÓN\n\nMúsico: ${nombre}\nTotal: ${money(totalOferta)}\n\n¿Deseas confirmar?`))return;b.disabled=true;try{const r=await supabaseClient.rpc(o.pricing_model==='v2'?'confirmar_contratacion_cliente_v2':'confirmar_contratacion_cliente',{p_offer_id:o.id});if(r.error)throw r.error;const bookingId=typeof r.data==='string'?r.data:r.data?.id;let folio=null;if(bookingId){const consulta=await supabaseClient.from('bookings').select('booking_folio').eq('id',bookingId).maybeSingle();if(consulta.error)console.warn('No se pudo consultar el folio:',consulta.error);else folio=consulta.data?.booking_folio;}alert(folio?'Contratación registrada. Folio: '+folio+'\nPago pendiente.':'Contratación registrada. Pago pendiente. Consulta el folio en Mis contrataciones.');await cargarContratacionesCliente();}catch(error){alert(error.message);b.disabled=false;}});b.className='btn';div.append(b);}c.append(div);}lista.append(c);}}
$('actualizarContratacionesCliente')?.addEventListener('click',cargarContratacionesCliente);
async function cargarSolicitudesMusico(){const c=$('contenidoSolicitudesMusico'),e=epoch;if(!c)return;c.hidden=false;c.textContent='Cargando tus ofertas...';const u=await getUser();if(e!==epoch)return;if(!u){c.textContent='Inicia sesión.';return;}const m=await supabaseClient.from('musicians').select('id').eq('user_id',u.id).maybeSingle();if(e!==epoch)return;if(m.error||!m.data){c.textContent='No se encontró tu perfil.';return;}const {data,error}=await supabaseClient.from('offers').select('id,event_request_id,musician_price_mxn,customer_total_mxn,commission_bps,commission_vat_bps,travel_fee_mxn,commission_vat_mxn,quoted_total_mxn,pricing_model,status,musician_note,created_at,bookings(id,booking_folio,accepted_offer_id,status,agreed_total_mxn,musician_payout_mxn,commission_mxn,musician_fee_mxn,travel_fee_mxn,commission_vat_mxn,commission_bps,commission_vat_bps,pricing_model),event_requests!offers_event_request_id_fkey(event_type,event_date,event_timezone,zone,genre,duration_minutes,budget_includes_all_costs,details,status)').eq('musician_id',m.data.id).order('created_at',{ascending:false});if(e!==epoch||u.id!==sesionId)return;if(error){c.textContent='No se pudieron cargar las ofertas: '+error.message;return;}c.replaceChildren(node('h3',`Mis solicitudes (${data.length})`));if(!data.length)line(c,'Aún no tienes ofertas.');for(const o of data){const s=one(o.event_requests),a=node('article',null,'oferta-musico-card');a.append(node('h4',s?.event_type||'Evento musical'));line(a,'Fecha: '+fechaZona(s?.event_date,s?.event_timezone));line(a,'Zona horaria del evento: '+(s?.event_timezone||'America/Mexico_City'));line(a,'Zona: '+(s?.zone||'No especificada'));line(a,'Género: '+(s?.genre||'No especificado'));line(a,'Duración: '+(s?.duration_minutes==null?'No especificada':s.duration_minutes+' minutos'));if(o.status==='accepted'){const pagoMusico=(Number(o.musician_price_mxn)||0)+(Number(o.travel_fee_mxn)||0);line(a,'Total que recibirás (incluye viáticos): '+money(pagoMusico));}if(s?.budget_includes_all_costs===true&&o.status==='pending'){const {data:limiteData,error:limiteError}=await supabaseClient.rpc('mimur_limite_recibir_oferta',{p_offer_id:o.id});const limite=limiteError?null:(Array.isArray(limiteData)?limiteData[0]?.max_musician_payout_mxn:limiteData?.max_musician_payout_mxn);line(a,limite==null?'El máximo disponible se confirmará al configurar el traslado de tu zona.':'Máximo que puedes recibir, incluidos viáticos: '+money(limite));}line(a,'Estado: '+(o.status==='accepted'?'Aceptada':estadosOferta[o.status]||o.status));if(s?.details)line(a,'Detalles: '+s.details);if(o.musician_note)line(a,'Nota: '+o.musician_note);const r=(Array.isArray(o.bookings)?o.bookings:o.bookings?[o.bookings]:[]).find(x=>x.accepted_offer_id===o.id);if(r){const p=node('div',null,'reserva-musico');p.append(node('h4','Contratación registrada'));line(p,'Folio: '+(r.booking_folio||'Pendiente de consultar'));line(p,estadosReserva[r.status]||r.status);line(p,'Total que recibirás (incluye viáticos): '+money(r.musician_payout_mxn));a.append(p);}if(o.status==='pending'&&['open','matching','offers_received'].includes(s?.status)&&new Date(s.event_date)>new Date()){const p=node('div',null,'acciones-oferta'),b=button('Enviar cotización',()=>responderOfertaMusico(o,'accepted',b,d,s)),d=button('Rechazar solicitud',()=>responderOfertaMusico(o,'declined',b,d));p.append(b,d);a.append(p);}c.append(a);}}
async function responderOfertaMusico(oferta, decision, aceptar, rechazar, solicitud = null) {
 let precio = null;
 if (decision === 'accepted') {
  const usaModeloV2 = solicitud?.budget_includes_all_costs === true;
  const puntosBase = oferta.commission_bps;
  if (!usaModeloV2 && (!Number.isInteger(puntosBase) || ![1000, 1500].includes(puntosBase))) {
   alert('No pudimos verificar la comisión de esta cotización. Actualiza tus solicitudes e inténtalo de nuevo.');
   return;
  }

  const entrada = prompt(usaModeloV2
   ? 'El máximo que puedes recibir incluye tus honorarios y viáticos. Ingresa tus honorarios base en MXN; el traslado configurado se agregará automáticamente. No lo sumes otra vez.'
   : 'Ingresa el total que deseas recibir por tus servicios, incluidos tus viáticos, en MXN.'
  );
  if (entrada === null) return;
  precio = Number(entrada);
  if (!/^\d+$/.test(entrada.trim()) || !Number.isSafeInteger(precio) || precio < 10 || precio > 1000000) {
   alert('Ingresa un precio entero entre $10 y $1,000,000 MXN.');
   return;
  }

  let resumen;
  if (usaModeloV2) {
   let vista;
   try { vista = await supabaseClient.rpc('previsualizar_cotizacion_mimur',{p_offer_id:oferta.id,p_precio_mxn:precio}); }
   catch (error) { alert('No se pudo calcular la cotización: '+error.message); return; }
   if (vista.error) { alert('No se pudo calcular la cotización: '+vista.error.message); return; }
   const cotizacion = Array.isArray(vista.data) ? vista.data[0] : vista.data;
   if (!cotizacion) { alert('No se pudo calcular el total de la cotización.'); return; }
   if (!cotizacion.within_budget) { alert('El total de tu cotización supera el presupuesto máximo del cliente. Ajusta tus honorarios.'); return; }
   const tasa = new Intl.NumberFormat('es-MX',{style:'percent',maximumFractionDigits:2}).format(cotizacion.commission_bps/10000);
   resumen = ['RESUMEN DE TU COTIZACIÓN','','TOTAL QUE RECIBIRÁS (incluye viáticos): '+money(cotizacion.musician_fee_mxn+cotizacion.travel_fee_mxn),'','Tu cotización respeta el límite disponible para esta solicitud.','¿Enviar cotización?'].join('\n');
  } else {
   const comision = Math.floor(precio * puntosBase / 10000);
   const total = precio + comision;
   const tasa = new Intl.NumberFormat('es-MX', { style: 'percent', maximumFractionDigits: 2 }).format(puntosBase / 10000);
   resumen = ['RESUMEN DE TU COTIZACIÓN','','TOTAL QUE RECIBIRÁS: '+money(precio),'','¿Enviar cotización?'].join('\n');
  }
  if (!confirm(resumen)) return;
 } else if (decision === 'declined') {
  if (!confirm('¿Rechazar esta oferta?')) return;
 } else {
  return;
 }

 aceptar.disabled = rechazar.disabled = true;
 try {
  const { error } = solicitud?.budget_includes_all_costs === true && decision === 'accepted'
   ? await supabaseClient.rpc('responder_oferta_musico_v2',{p_offer_id:oferta.id,p_precio_mxn:precio})
   : await supabaseClient.rpc('responder_oferta_musico',{p_offer_id:oferta.id,p_decision:decision,p_precio_mxn:precio});
  if (error) throw error;
  alert(decision === 'accepted' ? '¡Cotización enviada!' : 'Oferta rechazada.');
  await cargarSolicitudesMusico();
 } catch (error) {
  alert(error.message);
  aceptar.disabled = rechazar.disabled = false;
 }
}
$('verSolicitudesMusico')?.addEventListener('click',()=>{const c=$('contenidoSolicitudesMusico');if(c.hidden)cargarSolicitudesMusico();else c.hidden=true;});
function actualizarPanelCliente(u){if($('panelCliente'))$('panelCliente').hidden=!u;if($('estadoContratacionesCliente'))$('estadoContratacionesCliente').textContent=u?'Tu cuenta está activa. Consulta tus solicitudes.':'Inicia sesión para consultar tus contrataciones.';}
function actualizarSesion(session){const u=session?.user||null,id=u?.id||null,cambioUsuario=id!==sesionId;void actualizarPanelAdmin(u);mostrarDatosAcceso(session);setTimeout(()=>cargarDatosCuenta(session),0);if(cambioUsuario){sesionId=id;ubicacionBusquedaCliente=null;ubicacionPromptUser=null;epoch++;favoritos.clear();$('listaContratacionesCliente')?.replaceChildren();$('listaMisFotos')?.replaceChildren();const c=$('contenidoSolicitudesMusico');if(c){c.hidden=true;c.replaceChildren();}$('lead')?.reset();actualizarPanelMusico(null,null);render();}actualizarPanelCliente(u);if(cambioUsuario&&u)setTimeout(()=>solicitarUbicacionAlCliente(id),250);if($('openAccount'))$('openAccount').textContent=u?'Mi cuenta ✓':'Mi cuenta';if($('signOut'))$('signOut').hidden=!u;$('accountAccess').hidden=!!u;if($('signIn'))$('signIn').hidden=!!u;if($('signUp'))$('signUp').hidden=!!u;if(!u&&$('leadMsg'))$('leadMsg').textContent='Inicia sesión para consultar o editar tu perfil de músico.';if(u){const e=epoch;setTimeout(async()=>{if(e!==epoch)return;await cargarMiPerfilMusico();if(e===epoch)await cargarFavoritos();},0);}}
const authForm=$('authForm'),authMsg=$('authMsg'),account=$('accountDialog');
const datosCuenta = document.createElement('section');
datosCuenta.id = 'datosCuenta';
datosCuenta.hidden = true;
datosCuenta.innerHTML = `
 <h3>Datos de acceso</h3>
 <p>Correo de la cuenta: <strong id="correoCuenta"></strong></p>
 <button type="button" class="btn secondary" id="mostrarCambioClave">Cambiar contraseña</button>
 <form id="cambioClave" hidden>
  <label>Nueva contraseña<input name="nueva" type="password" autocomplete="new-password" minlength="12" required></label>
  <label>Confirmar contraseña<input name="confirmacion" type="password" autocomplete="new-password" minlength="12" required></label>
  <small>Mínimo 12 caracteres, mayúscula, minúscula, número y símbolo.</small>
  <button class="btn" type="submit">Guardar contraseña</button>
  <p role="status" aria-live="polite"></p>
 </form>`;
account.insertBefore(datosCuenta, $('accountChoices'));
const cambioClave = $('cambioClave');
const perfilCuenta = document.createElement('section');
perfilCuenta.hidden = true;
perfilCuenta.id = 'perfilCuenta';
perfilCuenta.innerHTML = `
 <h3>Datos personales</h3>
 <p>Tipo de cuenta: <strong id="rolCuenta"></strong></p>
 <form id="formPerfilCuenta">
  <label>Nombre<input name="display_name" maxlength="100" required autocomplete="name"></label>
  <label>Teléfono<input name="phone" type="tel" maxlength="30" autocomplete="tel"></label>
  <label>Ciudad<input name="city" maxlength="100" autocomplete="address-level2"></label>
  <button type="submit" class="btn">Guardar datos</button>
  <p role="status" aria-live="polite"></p>
 </form>`;
account.insertBefore(perfilCuenta, datosCuenta);
const formPerfilCuenta = $('formPerfilCuenta');
let perfilCuentaVersion = 0;
async function cargarDatosCuenta(session) {
 const version = ++perfilCuentaVersion;
 const u = session?.user;
 perfilCuenta.hidden = !u;
 formPerfilCuenta.reset();
 const msg = formPerfilCuenta.querySelector('[role="status"]');
 const btn = formPerfilCuenta.querySelector('button');
 msg.textContent = '';
 $('rolCuenta').textContent = '';
 btn.disabled = true;
 if (!u) return;
 msg.textContent = 'Cargando datos…';
 try {
  const {data,error} = await supabaseClient.from('profiles').select('display_name,phone,city,role').eq('id',u.id).single();
  if (version !== perfilCuentaVersion) return;
  if (error) throw error;
  for (const campo of ['display_name','phone','city']) formPerfilCuenta.elements[campo].value = data[campo] || '';
  $('rolCuenta').textContent = ({customer:'Cliente',musician:'Músico',admin:'Administrador'})[data.role] || data.role;
  msg.textContent = '';
  btn.disabled = false;
 } catch {
  if (version === perfilCuentaVersion) msg.textContent = 'No se pudieron cargar los datos. Vuelve a abrir tu cuenta.';
 }
}
formPerfilCuenta.addEventListener('submit', async e => {
 e.preventDefault();
 const version = perfilCuentaVersion;
 const {data:{session}} = await supabaseClient.auth.getSession();
 if (!session || version !== perfilCuentaVersion) return;
 const msg = formPerfilCuenta.querySelector('[role="status"]');
 const btn = formPerfilCuenta.querySelector('button');
 const nombre = formPerfilCuenta.elements.display_name.value.trim();
 if (!nombre) {msg.textContent = 'Escribe tu nombre.';return;}
 btn.disabled = true;
 msg.textContent = 'Guardando…';
 try {
  const {error} = await supabaseClient.from('profiles').update({
   display_name:nombre,
   phone:formPerfilCuenta.elements.phone.value.trim() || null,
   city:formPerfilCuenta.elements.city.value.trim() || null
  }).eq('id',session.user.id).select('id').single();
  if (error) throw error;
  if (version === perfilCuentaVersion) msg.textContent = 'Datos guardados correctamente.';
 } catch {
  if (version === perfilCuentaVersion) msg.textContent = 'No se pudieron guardar los datos.';
 } finally {if (version === perfilCuentaVersion) btn.disabled = false;}
});

function mostrarDatosAcceso(session) {
 const u = session?.user;
 datosCuenta.hidden = !u;
 $('correoCuenta').textContent = u?.email || '';
 cambioClave.hidden = true;
 cambioClave.reset();
 cambioClave.querySelector('[role="status"]').textContent = '';
}
$('mostrarCambioClave').addEventListener('click', () => {
 cambioClave.hidden = !cambioClave.hidden;
 if (!cambioClave.hidden) cambioClave.elements.nueva.focus();
 else cambioClave.reset();
});
cambioClave.addEventListener('submit', async e => {
 e.preventDefault();
 const p = cambioClave.elements.nueva.value;
 const msg = cambioClave.querySelector('[role="status"]');
 const btn = cambioClave.querySelector('button');
 if (p !== cambioClave.elements.confirmacion.value) {msg.textContent = 'Las contraseñas no coinciden.';return;}
 if (Array.from(p).length < 12 || !/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p) || !/[^a-zA-Z0-9\\s]/.test(p)) {
  msg.textContent = 'La contraseña debe cumplir los requisitos indicados.';return;
 }
 btn.disabled = true;
 try {
  const {error} = await supabaseClient.auth.updateUser({password:p});
  if (error) throw error;
  cambioClave.reset();
  msg.textContent = 'Contraseña actualizada.';
 } catch {
  msg.textContent = 'No se pudo cambiar la contraseña. Si es necesario, cierra sesión y utiliza «Olvidé mi contraseña».';
 } finally {btn.disabled = false;}
});

let destinoCuenta = null;

function mostrarOpcionesCuenta() {
 destinoCuenta = null;
 $('accountChoices').hidden = false;
 authForm.hidden = true;
 authForm.elements.password.value = '';
 authMsg.textContent = '';
}

function mostrarAccesoCuenta(destino) {
 destinoCuenta = destino;
 $('accountChoices').hidden = true;
 authForm.hidden = false;
 $('authPurpose').textContent = destino === 'cuenta' ? 'Accede para crear tu perfil artístico'
  : destino === 'explorar' ? 'Accede para contratar músicos' : 'Crear cuenta o iniciar sesión';
 authMsg.textContent = '';
 authForm.elements.email.focus();
}

function elegirUsoCuenta(destino) {
 if (!sesionId) {
  mostrarAccesoCuenta(destino);
  return;
 }
 account.close();
 irVista(destino, destino === 'cuenta' ? 'registro' : undefined);
}

function abrirMiCuenta(destino = null) {
 mostrarOpcionesCuenta();
 if (!account.open) account.showModal();
 if (destino) mostrarAccesoCuenta(destino);
}

$('openAccount').addEventListener('click', () => abrirMiCuenta());
$('closeAccount').addEventListener('click', () => account.close());
$('accountBack').addEventListener('click', () => {
 mostrarOpcionesCuenta();
 $('accountHire').focus();
});
$('accountHire').addEventListener('click', () => elegirUsoCuenta('explorar'));
$('accountArtist').addEventListener('click', () => elegirUsoCuenta('cuenta'));
$('accountAccess').addEventListener('click', () => mostrarAccesoCuenta(null));
account.addEventListener('click', e => { if (e.target === account) account.close(); });
async function autenticar(registro){
 if(!authForm.elements.email.reportValidity()||!authForm.elements.password.reportValidity())return;
 const email=authForm.elements.email.value.trim(),password=authForm.elements.password.value;
 const botones=[$('signUp'),$('signIn')];if(botones.some(b=>b.disabled))return;
 if(registro){const requisitos=[];if(Array.from(password).length<12)requisitos.push('al menos 12 caracteres');if(!/[A-Z]/.test(password))requisitos.push('una letra mayúscula');if(!/[a-z]/.test(password))requisitos.push('una letra minúscula');if(!/[0-9]/.test(password))requisitos.push('un número');if(!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(password))requisitos.push('un símbolo especial');if(requisitos.length){authMsg.textContent='Tu contraseña debe incluir: '+requisitos.join(', ')+'.';return;}}
 botones.forEach(b=>b.disabled=true);authMsg.textContent=registro?'Creando cuenta...':'Iniciando sesión...';
 try{const r=registro?await supabaseClient.auth.signUp({email,password,options:{data:{display_name:email.split('@')[0]}}}):await supabaseClient.auth.signInWithPassword({email,password});if(r.error)throw r.error;if(r.data.session){const destino=destinoCuenta;actualizarSesion(r.data.session);authMsg.textContent='¡Bienvenido a MiMuR!';account.close();if(destino)irVista(destino,destino==='cuenta'?'registro':undefined);}else authMsg.textContent='Registro recibido. Revisa tu correo para confirmar la cuenta.';authForm.elements.password.value='';}catch(error){authMsg.textContent=({weak_password:'La contraseña no cumple los requisitos de seguridad de MiMuR.',invalid_credentials:'El correo electrónico o la contraseña son incorrectos.',email_not_confirmed:'Debes confirmar tu correo electrónico antes de iniciar sesión.'})[error.code]||'Error: '+error.message;}finally{botones.forEach(b=>b.disabled=false);}
}
authForm.addEventListener('submit',e=>{e.preventDefault();if(!sesionId)autenticar(false);});
$('signUp')?.addEventListener('click',()=>autenticar(true));$('signIn')?.addEventListener('click',()=>autenticar(false));$('signOut')?.addEventListener('click',async()=>{const b=$('signOut');b.disabled=true;try{const {error}=await supabaseClient.auth.signOut();if(error)throw error;actualizarSesion(null);account.close();authMsg.textContent='Has cerrado sesión correctamente.';}catch(error){authMsg.textContent=error.message;}finally{b.disabled=false;}});
const recuperarAcceso = node('button', 'Olvidé mi contraseña', 'btn secondary');
recuperarAcceso.type = 'button';
authForm.append(recuperarAcceso);
recuperarAcceso.addEventListener('click', async () => {
 const correo = authForm.elements.email;
 if (!correo.reportValidity()) return;
 recuperarAcceso.disabled = true;
 authMsg.textContent = 'Solicitando enlace…';
 try {
  const redirectTo = new URL('./', location.href).href;
  const {error} = await supabaseClient.auth.resetPasswordForEmail(correo.value.trim(), {redirectTo});
  if (error) throw error;
  authMsg.textContent = 'Si el correo está registrado, recibirás un enlace de recuperación.';
 } catch {
  authMsg.textContent = 'No se pudo solicitar el enlace. Inténtalo más tarde.';
 } finally {
  recuperarAcceso.disabled = false;
 }
});

const dialogoRecuperacion = document.createElement('dialog');
dialogoRecuperacion.setAttribute('aria-labelledby', 'tituloRecuperacion');
dialogoRecuperacion.innerHTML = `
 <form>
  <h2 id="tituloRecuperacion">Restablecer contraseña</h2>
  <label>Nueva contraseña
   <input name="nueva" type="password" autocomplete="new-password" minlength="12" required>
  </label>
  <small>Usa al menos 12 caracteres, incluyendo mayúscula, minúscula, número y símbolo.</small>
  <label>Confirma la nueva contraseña
   <input name="confirmacion" type="password" autocomplete="new-password" minlength="12" required>
  </label>
  <button class="btn" type="submit">Guardar contraseña</button>
  <p role="status" aria-live="polite"></p>
 </form>`;
document.body.append(dialogoRecuperacion);
const formularioRecuperacion = dialogoRecuperacion.querySelector('form');
const mensajeRecuperacion = formularioRecuperacion.querySelector('[role="status"]');
const guardarContrasena = formularioRecuperacion.querySelector('button');
formularioRecuperacion.addEventListener('submit', async (evento) => {
 evento.preventDefault();
 const password = formularioRecuperacion.elements.nueva.value;
 if (password !== formularioRecuperacion.elements.confirmacion.value) {
  mensajeRecuperacion.textContent = 'Las contraseñas deben coincidir.';
  return;
 }
 if (Array.from(password).length < 12 || !/[A-Z]/.test(password) ||
     !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(password)) {
  mensajeRecuperacion.textContent = 'Usa al menos 12 caracteres, con mayúscula, minúscula, número y símbolo.';
  return;
 }
 guardarContrasena.disabled = true;
 try {
  const {error} = await supabaseClient.auth.updateUser({password});
  if (error) throw error;
  formularioRecuperacion.reset();
  formularioRecuperacion.querySelectorAll('label, small').forEach(elemento => { elemento.hidden = true; });
  mensajeRecuperacion.textContent = 'Tu contraseña se actualizó.';
  guardarContrasena.type = 'button';
  guardarContrasena.textContent = 'Continuar';
  guardarContrasena.onclick = () => dialogoRecuperacion.close();
 } catch (error) {
  mensajeRecuperacion.textContent = error.code === 'weak_password'
   ? 'La contraseña no cumple los requisitos de seguridad de MiMuR.'
   : 'No se pudo cambiar la contraseña. Si el enlace venció, solicita uno nuevo.';
 } finally {
  guardarContrasena.disabled = false;
 }
});
dialogoRecuperacion.addEventListener('close', () => {
 formularioRecuperacion.reset();
 formularioRecuperacion.querySelectorAll('label, small').forEach(elemento => { elemento.hidden = false; });
 guardarContrasena.type = 'submit';
 guardarContrasena.textContent = 'Guardar contraseña';
 guardarContrasena.onclick = null;
 mensajeRecuperacion.textContent = '';
});

supabaseClient.auth.onAuthStateChange((event, session) => {
 actualizarSesion(session);
 if (event === 'PASSWORD_RECOVERY' && session && !dialogoRecuperacion.open) {
  dialogoRecuperacion.showModal();
 }
});
for(const id of ['q','genre','zone'])$(id)?.addEventListener(id==='q'?'input':'change',render);
let installEvent;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;if($('install'))$('install').hidden=false;});if($('install'))$('install').onclick=async()=>{if(!installEvent){alert('Usa el menú del navegador y selecciona Instalar aplicación o Añadir a pantalla de inicio.');return;}installEvent.prompt();await installEvent.userChoice;installEvent=null;$('install').hidden=true;};
if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost'))window.addEventListener('load',async()=>{try{const r=await navigator.serviceWorker.register('./sw.js');await r.update();document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')r.update().catch(console.warn);});}catch(error){console.warn(error);}});

let adminRevisionUsuario=null;
async function actualizarPanelAdmin(usuario){
 const nav=$('navAdmin'),panel=$('panelAdmin');
 if(nav)nav.hidden=true;
 if(panel)panel.hidden=true;
 adminRevisionUsuario=usuario?.id||null;
 if(!usuario)return;
 const {data,error}=await supabaseClient.from('profiles').select('role').eq('id',usuario.id).maybeSingle();
 if(usuario.id!==adminRevisionUsuario)return;
 if(error){console.warn('No se pudo verificar el rol administrativo:',error);return;}
 if(data?.role==='admin'){if(nav)nav.hidden=false;if(panel)panel.hidden=false;}
}
async function cargarRevisionAdmin(){
 const panel=$('listaRevisionAdmin'),estado=$('estadoRevisionAdmin');
 if(!panel||!estado||!adminRevisionUsuario)return;
 estado.textContent='Cargando perfiles para revisión…';panel.replaceChildren();
 const {data,error}=await supabaseClient.rpc('mimur_admin_list_musician_reviews');
 if(error){estado.textContent='No se pudo cargar la bandeja. Verifica que tu cuenta tenga rol de administrador.';console.error(error);return;}
 const items=data||[];
 if(!items.length){estado.textContent='No hay perfiles registrados para revisar.';return;}
 estado.textContent=items.length+' perfil(es) en la bandeja de revisión.';
 for(const m of items){
  const card=node('article',null,'admin-review-card');
  const heading=node('div',null,'admin-review-heading');
  const title=node('h3',m.artist_name||'Perfil sin nombre');
  const status=node('span',({pending:'Pendiente',needs_changes:'Requiere correcciones',rejected:'Rechazado',approved:'Aprobado'})[m.review_status]||m.review_status,'admin-review-status');
  heading.append(title,status);card.append(heading);
  const detail=node('p','Zona: '+(m.zone||'Sin zona')+' · Géneros: '+((m.genres||[]).join(', ')||'Sin género')+' · Radio: '+(m.service_radius_km??'—')+' km');
  card.append(detail);
  if(m.bio)card.append(node('p',m.bio));
  if(m.experience)card.append(node('p','Experiencia: '+m.experience));
  if(m.instruments?.length)card.append(node('p','Instrumentos: '+m.instruments.join(', ')));
  if(m.repertoire?.length)card.append(node('p','Repertorio: '+m.repertoire.join(', ')));
  if(m.members?.length)card.append(node('p','Integrantes: '+m.members.join(', ')));
  if(m.equipment)card.append(node('p','Equipo: '+m.equipment));
  if(m.services?.length)card.append(node('p','Servicios: '+m.services.join(', ')));
  card.append(node('p','Tarifa por evento: '+money(m.event_price_mxn)+' · Por hora: '+money(m.hourly_price_mxn)));
  if(m.offers_substitutions)card.append(node('p','Ofrece suplencias: '+money(m.substitute_fee_mxn)+' · Viáticos: '+money(m.substitute_travel_fee_mxn)));
  const media=node('div',null,'admin-review-media');
  if(m.video_url&&validarUrlVideoSocial(m.video_url)){const link=node('a','Abrir video principal');link.href=m.video_url;link.target='_blank';link.rel='noopener noreferrer';media.append(link);}
  for(const url of m.video_urls||[]){if(url!==m.video_url&&validarUrlVideoSocial(url)){const link=node('a','Video adicional');link.href=url;link.target='_blank';link.rel='noopener noreferrer';media.append(link);}}
  for(const url of m.photo_urls||[]){const parsed=httpsUrl(url);if(parsed){const link=node('a','Ver fotografía');link.href=parsed.href;link.target='_blank';link.rel='noopener noreferrer';media.append(link);}}
  card.append(media);
  if(m.review_note)card.append(node('p','Última observación: '+m.review_note,'admin-review-note'));
  const actions=node('div',null,'admin-review-actions');
  const approve=button('Aprobar perfil',async()=>{if(!confirm('¿Aprobar y publicar el perfil de '+m.artist_name+'?'))return;await resolverRevisionAdmin(m.id,'approved',null,approve);});
  const changes=button('Solicitar correcciones',async()=>{const note=prompt('Describe claramente qué debe corregir el músico:');if(!note?.trim())return;await resolverRevisionAdmin(m.id,'needs_changes',note.trim(),changes);});
  const reject=button('Rechazar',async()=>{const note=prompt('Indica el motivo del rechazo:');if(!note?.trim())return;await resolverRevisionAdmin(m.id,'rejected',note.trim(),reject);});
  approve.className='btn';changes.className='btn secondary';reject.className='btn secondary';
  actions.append(approve,changes,reject);card.append(actions);panel.append(card);
 }
}
async function resolverRevisionAdmin(id,decision,note,control){
 if(control)control.disabled=true;
 const {error}=await supabaseClient.rpc('mimur_admin_review_musician',{p_musician_id:id,p_decision:decision,p_note:note});
 if(error){alert('No se pudo guardar la revisión: '+error.message);if(control)control.disabled=false;return;}
 await cargarRevisionAdmin();
}
$('actualizarRevisionAdmin')?.addEventListener('click',()=>void cargarRevisionAdmin());
function aplicarVista(){
 const visibles={inicio:['inicio','mapaMusicos','invitacionMusico'],explorar:['buscar','categorias','resultados'],favoritos:['resultados'],solicitudes:['panelCliente','panelMusico'],cuenta:['panelMusico','registro'],hueso:['panelMusico'],admin:['panelAdmin'],perfil:['perfilPublicoMusico']}[vista]||[];
 document.body.classList.toggle('vista-hueso',vista==='hueso');
 document.querySelectorAll('main > section').forEach(el=>{if(visibles.includes(el.id))el.style.removeProperty('display');else el.style.display='none';});
 $('tituloResultados').textContent=vista==='favoritos'?'Mis favoritos':'Músicos para tu evento';
 document.querySelectorAll('.bottom-nav button').forEach(b=>{if(b.dataset.view===(vista==='perfil'?retornoPerfil:vista))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
}
function irVista(v, destino){if(['favoritos','solicitudes','cuenta','hueso'].includes(v)&&!sesionId){abrirMiCuenta(v);return;}if(v==='hueso'&&$('navHueso')?.hidden)return;if(v==='admin'&&$('navAdmin')?.hidden)return;if(perfilAbierto)cerrarPerfil();vista=v;aplicarVista();render();if(destino)$(destino).scrollIntoView({block:'start'});else window.scrollTo(0,0);if(v==='solicitudes'){cargarContratacionesCliente();if(!$('panelMusico').hidden)cargarSolicitudesMusico();}if(v==='admin')void cargarRevisionAdmin(); }
document.querySelectorAll('.bottom-nav button').forEach(b=>b.onclick=()=>irVista(b.dataset.view));
document.querySelectorAll('a[href="#inicio"]').forEach(b=>b.onclick=e=>{e.preventDefault();irVista('inicio');});
document.querySelectorAll('a[href="#registro"]').forEach(b => {
 b.onclick = e => { e.preventDefault(); irVista('cuenta', 'registro'); };
});
$('editarPerfilMusico').addEventListener('click', () => irVista('cuenta', 'registro'));
$('buscarMusicos').onclick=()=>irVista('explorar','resultados');
document.querySelectorAll('[data-category]').forEach(b => {
  b.onclick = () => {
    $('q').value = '';
    $('genre').value = b.dataset.category;
    irVista('explorar', 'resultados');
  };
});
const observarSesion=new MutationObserver(()=>{if(!sesionId&&['solicitudes','favoritos'].includes(vista))irVista('inicio');});observarSesion.observe($('signOut'),{attributes:true,attributeFilter:['hidden']});
aplicarVista();render();
const demoCompartido = perfilesDemostracion.find(m => '#musico-' + encodeURIComponent(m.id) === location.hash);
if (demoCompartido) abrirPerfilPublicoMusico(demoCompartido);
instalarFiltroHorario();
cargarMusicosAprobados();
