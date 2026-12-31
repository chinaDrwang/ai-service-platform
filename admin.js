(function(){
"use strict";
var cfg=window.APP_CONFIG||{},ready=!!(cfg.supabaseUrl&&cfg.supabaseAnonKey&&cfg.supabaseUrl.indexOf("YOUR_")<0&&cfg.supabaseAnonKey.indexOf("YOUR_")<0&&window.supabase);
var sb=ready?window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey):null,session=null;
var $=function(s){return document.querySelector(s)};
function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function toast(s){var t=$("#toast");t.textContent=s;t.classList.add("show");setTimeout(function(){t.classList.remove("show")},3000)}
function empty(s){return '<div class="empty-state">'+s+'</div>'}
async function init(){
 $("#year").textContent=new Date().getFullYear();
 if(!sb){$("#adminNotice").innerHTML='云端数据库尚未配置。请先查看 <a href="README.md" style="color:#3979e8">部署说明</a>。';return}
 var r=await sb.auth.getSession();session=r.data.session;
 if(!session){$("#adminIdentity").textContent="请先登录管理员邮箱";$("#adminNotice").innerHTML='<a href="dashboard.html" style="color:#3979e8">前往工作台登录 →</a>，登录后再返回此页。';return}
 var p=await sb.from("profiles").select("email,is_admin,display_name").eq("id",session.user.id).maybeSingle();
 if(p.error||!p.data||!p.data.is_admin){$("#adminIdentity").textContent=session.user.email||"";$("#adminNotice").textContent="此账号没有管理员权限。只有项目所有者在 Supabase SQL Editor 手动设置 is_admin=true 后，才可以访问管理功能。";return}
 $("#adminIdentity").textContent="管理员："+(p.data.display_name||p.data.email||session.user.email);$("#adminNotice").textContent="管理员权限已验证。审核动作将直接写入云端数据库。";$("#adminPanel").hidden=false;await refresh();
}
async function refresh(){await Promise.all([loadCreators(),loadRequests()])}
async function loadCreators(){
 var r=await sb.from("creator_profiles").select("*").order("created_at",{ascending:false}).limit(100);
 if(r.error){$("#creatorQueue").innerHTML=empty("加载失败："+esc(r.error.message));return}
 var a=r.data||[];$("#pendingCount").textContent=a.filter(x=>x.status==="pending").length;$("#approvedCount").textContent=a.filter(x=>x.status==="approved").length;
 $("#creatorQueue").innerHTML=a.length?a.map(function(c){return '<div class="data-row"><div><strong>'+esc(c.display_name)+' · '+esc((c.skills||[]).join("、"))+'</strong><small>作品集：<a href="'+esc(c.portfolio_url)+'" target="_blank" rel="noopener" style="color:#3979e8">查看案例 ↗</a><br>介绍：'+esc(c.bio||"暂无")+'<br>用户ID：'+esc(c.user_id)+'<br>申请时间：'+new Date(c.created_at).toLocaleString("zh-CN")+'</small></div><div class="data-actions"><span class="task-pill">'+esc(c.status)+'</span>'+(c.status==="pending"?'<button class="btn btn-primary btn-small" data-review="'+c.user_id+'" data-status="approved">审核通过</button><button class="btn btn-quiet btn-small" data-review="'+c.user_id+'" data-status="rejected">拒绝</button>':c.status==="rejected"?'<button class="btn btn-outline btn-small" data-review="'+c.user_id+'" data-status="approved">重新通过</button>':'<button class="btn btn-quiet btn-small" data-review="'+c.user_id+'" data-status="paused">暂停接单</button>')+'</div></div>'}).join(""):empty("暂无创作者申请。");
 $("#creatorQueue").querySelectorAll("[data-review]").forEach(function(b){b.addEventListener("click",async function(){var status=b.dataset.status;if(!confirm("确认将该创作者状态改为："+status+"？"))return;var r=await sb.from("creator_profiles").update({status:status,reviewed_at:new Date().toISOString()}).eq("user_id",b.dataset.review);if(r.error){toast("更新失败："+r.error.message);return}toast("创作者状态已更新。");await loadCreators()})});
}
async function loadRequests(){
 var r=await sb.from("service_requests").select("id,merchant_id,shop_name,city,title,service_type,budget_min,budget_max,status,created_at").order("created_at",{ascending:false}).limit(100);
 if(r.error){$("#requestQueue").innerHTML=empty("加载失败："+esc(r.error.message));return}
 var a=r.data||[];$("#openCount").textContent=a.filter(x=>x.status==="open").length;$("#allCount").textContent=a.length;
 $("#requestQueue").innerHTML=a.length?a.map(function(t){return '<div class="data-row"><div><strong>'+esc(t.title)+'</strong><small>'+esc(t.shop_name)+' · '+esc(t.service_type)+' · '+esc(t.city||"")+'<br>预算：¥'+esc(t.budget_min)+'–¥'+esc(t.budget_max)+' · 状态：'+esc(t.status)+'<br>商家账号ID：'+esc(t.merchant_id)+' · '+new Date(t.created_at).toLocaleString("zh-CN")+'</small></div><div class="data-actions"><span class="task-pill">'+esc(t.status)+'</span>'+(t.status==="open"?'<button class="btn btn-quiet btn-small" data-close="'+t.id+'">关闭需求</button>':'')+'</div></div>'}).join(""):empty("目前没有需求记录。");
 $("#requestQueue").querySelectorAll("[data-close]").forEach(function(b){b.addEventListener("click",async function(){if(!confirm("确认关闭这条需求？"))return;var r=await sb.from("service_requests").update({status:"cancelled",updated_at:new Date().toISOString()}).eq("id",b.dataset.close);if(r.error){toast("操作失败："+r.error.message);return}toast("需求已关闭。");await loadRequests()})});
}
$("#reloadCreators").addEventListener("click",loadCreators);$("#reloadRequests").addEventListener("click",loadRequests);
$("#adminLogout").addEventListener("click",async function(){if(sb)await sb.auth.signOut();location.href="index.html"});
init().catch(function(e){console.error(e);$("#adminNotice").textContent="管理页初始化失败，请刷新重试。"});
})();