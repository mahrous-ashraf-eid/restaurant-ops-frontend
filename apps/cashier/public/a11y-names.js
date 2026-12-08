/* names for unlabeled form fields (screen readers): label text nearby, else the first option / placeholder */
      (function(){var q=0;function fix(){q=0;document.querySelectorAll('select:not([aria-label]):not([aria-labelledby]),input:not([type=hidden]):not([aria-label]):not([aria-labelledby])').forEach(function(el){
        if(el.id&&document.querySelector('label[for="'+el.id+'"]'))return;if(el.closest('label'))return;
        var n=(el.getAttribute('title')||el.getAttribute('placeholder')||'').trim();
        if(!n){var p=el.previousElementSibling;if(p&&p.textContent.trim().length<40)n=p.textContent.trim();}
        if(!n&&el.parentElement){var l=el.parentElement.querySelector('label,.lbl,.field-label,small,span');if(l&&l!==el&&l.textContent.trim().length<40)n=l.textContent.trim();}
        if(!n&&el.tagName==='SELECT'&&el.options[0])n=el.options[0].text.trim();
        if(n)el.setAttribute('aria-label',n);});}
      new MutationObserver(function(){if(!q){q=1;setTimeout(fix,200);}}).observe(document.documentElement,{childList:true,subtree:true});})();
