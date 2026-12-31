(function(){
"use strict";
var cfg=window.APP_CONFIG||{},ready=!!(cfg.supabaseUrl&&cfg.supabaseAnonKey&&cfg.supabaseUrl.indexOf("YOUR_")<0&&cfg.supabaseAnonKey.indexOf("YOUR_")<0&&window.supabase);
var sb=ready?window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey):null;
var $=function(s){return document.querySelector(s)};
var session=null,profile=null;
function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function toast(s){var t=$("#toast");t.textContent=s;t.classList.add("show");setTimeout(function(){t.classList.remove("show")},3000)}
function note(s){$("#dashMessage").textContent=s}
function money(v){return "¥"+Number(v||0).toFixed(2)}
function empty(s){return '<div class="empty-state">'+s+'</div>'}
function messageMarkup(requestId,items,canSend){
 var body=(items||[]).map(function(m){return '<div class="message-item '+(m.sender_id===session.user.id?'mine':'')+'"><small>'+(m.sender_id===session.user.id?'我':'对方')+' · '+new Date(m.created_at).toLocaleString("zh-CN")+'</small><p>'+esc(m.content)+'</p></div>'}).join("");
 return '<div class="message-thread"><strong>订单沟通</strong>'+(body||'<small class="message-empty">暂时没有消息。</small>')+(canSend?'<form class="message-form" data-message-request="'+requestId+'"><textarea name="content" required maxlength="3000" placeholder="输入需求补充、修改意见或交付沟通…"></textarea><button class="btn btn-outline btn-small">发送消息</button></form>':'')+'</div>';
}
function bindMessageForms(root){
 root.querySelectorAll(".message-form").forEach(function(form){form.addEventListener("submit",async function(e){e.preventDefault();var content=new FormData(form).get("content").trim();if(!content)return;var r=await sb.from("messages").insert({request_id:form.dataset.messageRequest,sender_id:session.user.id,content:content});if(r.error){toast("消息发送失败："+r.error.message);return}toast("消息已发送。");if(profile.account_type==="merchant")await loadMerchant();else await loadCreator()})});
}
function signInForm(){return '<div class="panel"><h3>登录你的账号</h3><p style="font-size:11px;color:#7d8799;line-height:1.7">输入邮箱，我们会发送一次性登录链接。请在邮件中点击链接后返回工作台。</p><form id="dashLogin"><div class="field"><label>邮箱</label><input type="email" name="email" required placeholder="name@example.com"></div><div class="field"><label>账号身份</label><select name="account_type"><option value="merchant">商家</option><option value="creator">AI创作者</option></select></div><button class="form-submit">发送登录链接</button></form></div>'}
async function start(){
 $("#year").textContent=new Date().getFullYear();
 if(!sb){$("#dashMode").textContent="待配置";$("#dashContent").hidden=true;$("#dashMessage").innerHTML="当前项目尚未配置 Supabase 云端数据库。<br>请先按仓库 README 的步骤创建 Supabase 项目并填写 config.js。<br><br><a href='https://github.com/chinaDrwang/ai-service-platform/blob/main/README.md' style='color:#3979e8'>查看部署配置说明 →</a>";return}
 var r=await sb.auth.getSession();session=r.data.session;
 if(!session){showLogin();return}
 await loadWorkspace();
 sb.auth.onAuthStateChange(function(_e,s){session=s;if(!s){showLogin()}else{setTimeout(function(){loadWorkspace()},0)}});
}
function showLogin(){$("#dashWelcome").textContent="请使用发布需求或申请入驻时的邮箱登录。";$("#dashContent").hidden=true;$("#dashMode").textContent="未登录";$("#dashMessage").innerHTML="你尚未登录。"+signInForm();$("#dashMessage").querySelector("#dashLogin").addEventListener("submit",async function(e){e.preventDefault();var d=Object.fromEntries(new FormData(e.target));var r=await sb.auth.signInWithOtp({email:d.email,options:{shouldCreateUser:true,data:{account_type:d.account_type}}});if(r.error){toast("发送失败："+r.error.message);return}note("登录链接已发送到 "+d.email+"，请检查邮箱并点击链接。")})}
async function loadWorkspace(){
 $("#dashMode").textContent="已登录";
 var p=await sb.from("profiles").select("display_name,account_type,email").eq("id",session.user.id).maybeSingle();
 if(p.error){note("读取账号资料失败："+p.error.message);return}
 profile=p.data||{};$("#dashWelcome").textContent=(profile.display_name||session.user.email)+" · "+(profile.account_type==="creator"?"AI创作者":"商家");$("#dashMessage").textContent="账号已登录。订单与报价使用云端数据。";$("#dashContent").hidden=false;
 $("#merchantDesk").hidden=profile.account_type!=="merchant";$("#creatorDesk").hidden=profile.account_type!=="creator";
 if(profile.account_type==="merchant")await loadMerchant();
 else await loadCreator();
}
async function loadMerchant(){
 var result=await sb.from("service_requests").select("*").eq("merchant_id",session.user.id).order("created_at",{ascending:false}).limit(50);
 if(result.error){$("#merchantRequests").innerHTML=empty("读取订单失败："+esc(result.error.message));return}
 var requests=result.data||[];if(!requests.length){$("#merchantRequests").innerHTML=empty("你还没有发布需求。回到首页，点击「发布需求」即可开始。");return}
 var ids=requests.map(function(x){return x.id});
 var proposalsResult=await sb.from("proposals").select("*").in("request_id",ids).order("created_at",{ascending:true});
 var deliveriesResult=await sb.from("deliveries").select("*").in("request_id",ids).order("created_at",{ascending:false});
 var messagesResult=await sb.from("messages").select("*").in("request_id",ids).order("created_at",{ascending:true});
 var proposals=proposalsResult.data||[],deliveries=deliveriesResult.data||[],messages=messagesResult.data||[];
 $("#merchantRequests").innerHTML=requests.map(function(task){
  var bids=proposals.filter(function(b){return b.request_id===task.id});
  var delivery=deliveries.find(function(d){return d.request_id===task.id});
  var bidHtml=bids.length?bids.map(function(b){return '<div class="data-row"><div><strong>'+money(b.price)+' · '+b.delivery_days+'天交付</strong><small>'+esc(b.message)+'</small><small>报价状态：'+esc(b.status)+'</small></div>'+(task.status==="open"&&b.status==="pending"?'<button class="btn btn-primary btn-small" data-choose="'+b.id+'" data-request="'+task.id+'">选定创作者</button>':'')+'</div>'}).join(""):empty("还没有收到报价，请耐心等待或完善需求描述。");
  var deliveryHtml=delivery?'<div class="form-note">交付链接：<a href="'+esc(delivery.file_url)+'" target="_blank" rel="noopener" style="color:#3979e8">打开作品 ↗</a><br>'+esc(delivery.note||"")+'<br>交付状态：'+esc(delivery.status)+(delivery.status==="submitted"&&task.status==="delivered"?'<br><button class="btn btn-primary btn-small" data-confirm="'+delivery.id+'">确认验收完成</button>':'')+'</div>':"";
  return '<article class="task-row" style="display:block"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><div><h3>'+esc(task.title)+'</h3><p>'+esc(task.shop_name)+' · '+esc(task.service_type)+' · '+esc(task.city||"")+'</p></div><span class="task-pill">'+esc(task.status)+'</span></div><div class="task-tags"><span>预算 '+money(task.budget_min)+'–'+money(task.budget_max)+'</span><span>'+esc(task.deadline)+'</span><span>'+new Date(task.created_at).toLocaleDateString("zh-CN")+'</span></div><div style="margin-top:13px"><strong style="font-size:11px">创作者报价（'+bids.length+'）</strong>'+bidHtml+deliveryHtml+messageMarkup(task.id,messages.filter(function(m){return m.request_id===task.id}),bids.length>0&&(task.status==='open'||task.status==='matched'))+'</div></article>'
 }).join("");
 bindMessageForms($("#merchantRequests"));
 $("#merchantRequests").querySelectorAll("[data-choose]").forEach(function(b){b.addEventListener("click",async function(){if(!confirm("确认选择这位创作者？其他未选报价将关闭。"))return;var r=await sb.rpc("choose_proposal",{p_request_id:b.dataset.request,p_proposal_id:b.dataset.choose});if(r.error){toast("操作失败："+r.error.message);return}toast("已选定创作者，需求进入制作阶段。");await loadMerchant()})});
 $("#merchantRequests").querySelectorAll("[data-confirm]").forEach(function(b){b.addEventListener("click",async function(){if(!confirm("确认作品符合约定并完成验收？"))return;var r=await sb.rpc("confirm_delivery",{p_delivery_id:b.dataset.confirm});if(r.error){toast("验收失败："+r.error.message);return}toast("订单已验收完成。");await loadMerchant()})});
}
async function loadCreator(){
 var c=await sb.from("creator_profiles").select("*").eq("user_id",session.user.id).maybeSingle();
 if(c.error){$("#creatorProfileBox").innerHTML=empty("读取创作者资料失败："+esc(c.error.message));return}
 if(!c.data){$("#creatorStatusText").textContent="尚未申请入驻";$("#creatorProfileBox").innerHTML=empty("你还没有创作者资料。请回到首页点击「申请成为创作者」，提交案例。");$("#creatorProposals").innerHTML="";return}
 var info=c.data;$("#creatorStatusText").textContent="审核状态："+info.status;
 $("#creatorProfileBox").innerHTML='<div class="data-row"><div><strong>'+esc(info.display_name)+'</strong><small>擅长：'+esc((info.skills||[]).join("、"))+'<br>作品集：<a target="_blank" rel="noopener" style="color:#3979e8" href="'+esc(info.portfolio_url)+'">查看作品 ↗</a><br>'+esc(info.bio||"")+'</small></div><span class="task-pill">'+esc(info.status)+'</span></div>';
 var r=await sb.from("proposals").select("*").eq("creator_id",session.user.id).order("created_at",{ascending:false}).limit(50);
 if(r.error){$("#creatorProposals").innerHTML=empty("读取报价失败："+esc(r.error.message));return}
 var bids=r.data||[];if(!bids.length){$("#creatorProposals").innerHTML=empty("你还没有提交报价。审核通过后可前往需求大厅提交报价。");return}
 var reqIds=bids.map(function(b){return b.request_id});
 var req=await sb.from("service_requests").select("id,title,shop_name,service_type,status").in("id",reqIds);
 var reqMap={};(req.data||[]).forEach(function(x){reqMap[x.id]=x});
 var del=await sb.from("deliveries").select("*").eq("creator_id",session.user.id).in("request_id",reqIds);
 var messagesResult=await sb.from("messages").select("*").in("request_id",reqIds).order("created_at",{ascending:true});
 var messages=messagesResult.data||[];
 var delMap={};(del.data||[]).forEach(function(x){if(!delMap[x.request_id])delMap[x.request_id]=x});
 $("#creatorProposals").innerHTML=bids.map(function(b){var t=reqMap[b.request_id]||{},d=delMap[b.request_id];var deliveryForm=b.status==="selected"&&!d?'<form class="deliver-form" data-request="'+b.request_id+'"><div class="field"><label>作品交付链接 *</label><input name="file_url" type="url" required placeholder="https://..."></div><div class="field"><label>交付说明</label><textarea name="note" placeholder="说明文件内容、格式和修改情况"></textarea></div><button class="form-submit blue">提交交付</button></form>':d?'<div class="form-note">已提交作品：<a href="'+esc(d.file_url)+'" target="_blank" rel="noopener" style="color:#3979e8">查看交付 ↗</a><br>状态：'+esc(d.status)+'</div>':"";
 return '<article class="task-row" style="display:block"><div style="display:flex;justify-content:space-between;gap:10px"><div><h3>'+esc(t.title||"需求")+'</h3><p>'+esc(t.shop_name||"社区商家")+' · '+esc(t.service_type||"")+'</p></div><span class="task-pill">'+esc(b.status)+'</span></div><div class="task-tags"><span>报价 '+money(b.price)+'</span><span>预计 '+b.delivery_days+' 天</span><span>需求状态 '+esc(t.status||"")+'</span></div><p style="margin-top:10px">'+esc(b.message)+'</p>'+deliveryForm+messageMarkup(b.request_id,messages.filter(function(m){return m.request_id===b.request_id}),b.status==='pending'||b.status==='selected')+'</article>'
 }).join("");
 bindMessageForms($("#creatorProposals"));
 $("#creatorProposals").querySelectorAll(".deliver-form").forEach(function(form){form.addEventListener("submit",async function(e){e.preventDefault();var d=Object.fromEntries(new FormData(form));var r=await sb.from("deliveries").insert({request_id:form.dataset.request,creator_id:session.user.id,file_url:d.file_url,note:d.note});if(r.error){toast("提交失败："+r.error.message);return}toast("交付已提交，等待商家验收。");await loadCreator()})});
}
$("#dashSignOut").addEventListener("click",async function(){if(sb){await sb.auth.signOut()}location.href="index.html"});
start().catch(function(e){console.error(e);note("工作台加载失败，请刷新页面重试。")});
})();