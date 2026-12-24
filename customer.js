import {customerConfig as config} from './customer-config.js';
const $=id=>document.getElementById(id), status=$('status'), dialog=$('address-dialog'), form=$('address-form'), list=$('addresses');
let db,user,revision,rows=[],epoch=0,recovery=false;
const redirectTo=location.origin+'/customer.html';
function check(result){
 if(result.error) throw result.error;
 return result.data;
}
function action(el,fn){
 const submit=el.tagName==='FORM', button=submit?el.querySelector('[type=submit]'):el;
 el[submit?'onsubmit':'onclick']=async e=>{
  e.preventDefault();
  if(button.disabled)return;
  button.disabled=true;
  try{await fn(el)}
  catch(err){
   const msg=err.code==='email_address_not_authorized'?'Public registration emails are not available yet. You can still check out with PayPal.':err.status===429?'Too many requests. Please wait before trying again.':
    err.code==='invalid_credentials'?'Check your email and password.':
    err.code==='email_not_confirmed'?'Confirm your email first.':
    err.code==='weak_password'?'Choose a stronger password.':
    err.code==='23505'||err.code==='PGRST116'?'Your address book changed. Reload before editing.':
    'Could not complete this request. Check your details and connection, then retry or contact support@kposkli.com.';
   (dialog.open?$('address-error'):status).textContent=msg;
  }finally{button.disabled=false}
 };
}
for(const b of document.querySelectorAll('[data-view]')) b.onclick=()=>{
 for(const t of document.querySelectorAll('[data-view]')){
  $('view-'+t.dataset.view).hidden=t!==b;
  t.setAttribute('aria-pressed',String(t===b));
 }
};
function edit(i){
 form.reset();
 $('address-error').textContent='';
 $('address-title').textContent=i<0?'Add delivery address':'Edit delivery address';
 for(const field of form.elements)if(field.name&&field.type==='text'||field.type==='tel')field.value=rows[i]?.[field.name]??'';
 form.elements.namedItem('id').value=String(i);
 form.elements.is_default.checked=i===0||!rows.length;
 form.elements.is_default.disabled=i===0||!rows.length;
 dialog.showModal();
}
$('close-address').onclick=()=>dialog.close();
$('add-address').onclick=()=>edit(-1);
function render(){
 list.replaceChildren();
 $('add-address').disabled=rows.length>=30;
 if(!rows.length)list.textContent='No saved addresses yet.';
 if(rows.length===30)status.textContent='Address limit reached (30).';
 rows.forEach((a,i)=>{
  const card=document.createElement('article'), p=document.createElement('p');
  card.className='address';
  p.textContent=[i===0?'DEFAULT':'',a.full_name,a.line1,a.line2,[a.city,a.region,a.postal_code].filter(Boolean).join(' '),a.country_code,a.phone].filter(Boolean).join('\n');
  card.append(p);
  function add(label,fn){
   const b=document.createElement('button');b.textContent=label;b.className='secondary';action(b,fn);card.append(b);
  }
  add('Edit',()=>edit(i));
  if(i)add('Make default',()=>save([a,...rows.filter((_,j)=>j!==i)]));
  add('Delete',()=>confirm('Remove this address?')&&save(rows.filter((_,j)=>j!==i)));
  list.append(card);
 });
}
async function save(entries){
 const token=epoch,owner=user.id, next=crypto.randomUUID();
 const table=db.from('address_books');
 const op=revision?table.update({entries,revision:next}).eq('owner',owner).eq('revision',revision):table.insert({owner,entries,revision:next});
 check(await op.select('revision').single());
 if(token!==epoch)return;
 revision=next;rows=entries;dialog.close();form.reset();render();status.textContent='Address book saved.';
}
action(form,async()=>{
 const data=Object.fromEntries(new FormData(form)),i=Number(data.id);
 delete data.id;delete data.is_default;
 for(const key in data)data[key]=data[key].trim();
 if(!data.full_name||!data.city||!data.line1){$('address-error').textContent='Enter your name, street and city.';return}
 data.country_code=data.country_code.toUpperCase();
 const entries=rows.slice();
 if(i>=0)entries.splice(i,1);
 entries.splice(form.elements.is_default.checked?0:i<0?entries.length:i,0,data);
 await save(entries);
});
async function session(event,s){
 if(event==='PASSWORD_RECOVERY')recovery=true;
 else if(user&&user.id===s?.user.id&&event!=='UPDATED')return;
 const token=++epoch;
 user=s?.user;rows=[];revision=null;dialog.close();form.reset();list.replaceChildren();
 $('account-email').textContent=user?.email||'';
 $('add-address').disabled=true;
 if(!user)recovery=false;
 $('auth').hidden=!!user;$('dashboard').hidden=!user||recovery;$('password-form').hidden=!recovery;
 if(!user){status.textContent='Sign in or create your account.';return}
 if(recovery){status.textContent='Set your new password below.';return}
 status.textContent='Loading addresses…';
 try{
  const result=check(await db.from('address_books').select('entries,revision').eq('owner',user.id).maybeSingle());
  if(epoch!==token)return;
  rows=result?.entries||[];revision=result?.revision;
  status.textContent='Signed in.';render();
 }catch{if(epoch===token)status.textContent='Unable to load addresses. Reload to retry.'}
}
for(const mode of ['login','register']) action($(mode+'-form'),async f=>{
 const {email,password}=Object.fromEntries(new FormData(f));
 const result=check(await (mode==='login'?db.auth.signInWithPassword({email,password}):db.auth.signUp({email,password,options:{emailRedirectTo:redirectTo}})));
 f.reset();
 if(!result.session)status.textContent='Check your inbox for a confirmation link. If already registered, sign in.';
});
action($('logout'),async()=>check(await db.auth.signOut({scope:'local'})));
for(const id of ['forgot','reset-signed-in'])action($(id),async()=>{
 const input=$('login-form').elements.email;
 if(!user&&!input.reportValidity())return;
 check(await db.auth.resetPasswordForEmail(user?.email||input.value,{redirectTo}));
 status.textContent='If your account exists, check your inbox for a reset link.';
});
action($('password-form'),async f=>{
 if(!recovery)return;
 check(await db.auth.updateUser({password:f.elements.password.value}));
 f.reset();recovery=false;await session('UPDATED',{user});
});
async function start(){
 if(!config.url||!config.publishableKey)return;
 const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
 db=createClient(config.url,config.publishableKey);
 db.auth.onAuthStateChange((event,s)=>{setTimeout(()=>session(event,s),0)});
 document.querySelectorAll('#auth [disabled]').forEach(el=>el.disabled=false);
}
start().catch(()=>status.textContent='Accounts unavailable. Reload or contact support@kposkli.com.');

