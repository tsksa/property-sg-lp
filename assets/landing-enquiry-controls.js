// Keep forms, answers and their links unobstructed on smaller screens.
(function(){
  if(!('IntersectionObserver' in window)) return;
  var visibleCards=new Set();
  var observer=new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
      if(entry.isIntersecting) visibleCards.add(entry.target);
      else visibleCards.delete(entry.target);
    });
    document.body.classList.toggle('lp-enquiry-visible',visibleCards.size>0);
  });
  document.querySelectorAll('.lp-form-card, .lp-faq').forEach(function(card){observer.observe(card);});
})();
