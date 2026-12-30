(function(){var q=document.getElementById("q"),c=document.getElementById("cat"),p=document.getElementById("price"),
cards=[].slice.call(document.querySelectorAll("[data-card]")),none=document.getElementById("none");
if(!q)return;function run(){var s=q.value.trim().toLowerCase(),n=0;cards.forEach(function(el){
var ok=(!s||el.dataset.text.indexOf(s)>-1)&&(!c.value||el.dataset.cat===c.value)&&(!p.value||el.dataset.price===p.value);
el.hidden=!ok;if(ok)n++});none.hidden=n>0}
[q,c,p].forEach(function(e){e.addEventListener("input",run)});
var u=new URLSearchParams(location.search);if(u.get("q"))q.value=u.get("q");run()})();
