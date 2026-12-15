#!/usr/bin/env python3
"""Browser-level adaptive interaction checks for the TOKI SATSUEI site."""
from __future__ import annotations
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from urllib.parse import quote
import json
from playwright.sync_api import sync_playwright

PUBLIC=Path(__file__).resolve().parents[1]
TEST_IMAGE="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="
def svg_test_image(width:int,height:int)->str:
 svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}"><rect width="{width}" height="{height}" fill="#252525"/></svg>'
 return "data:image/svg+xml;charset=utf-8,"+quote(svg,safe="")
LANDSCAPE_TEST_IMAGE=svg_test_image(1200,800)
PORTRAIT_TEST_IMAGE=svg_test_image(800,1200)
FIXTURE={"schema_version":2,"brand":"TOKI SATSUEI","categories":[{
 "id":"cosplay","title":"Cosplay","description":"Character portraits and costume details.","code":"01","image_count":3,"video_count":0,"media_count":3,
 "albums":[{"id":"cosplay-aurora-reverie","title":"Aurora Reverie","description":"A test album for original image proportions and cosplayer attribution.",
 "media":[
  {"type":"image","src":LANDSCAPE_TEST_IMAGE,"title":"Landscape frame","alt":"Landscape test frame"},
  {"type":"image","src":PORTRAIT_TEST_IMAGE,"title":"Portrait frame","alt":"Portrait test frame"},
  {"type":"image","src":TEST_IMAGE,"title":"Square frame","alt":"Square test frame"}]}]
}]}

def main():
 server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(PUBLIC)))
 thread=Thread(target=server.serve_forever,daemon=True);thread.start()
 base=f"http://127.0.0.1:{server.server_port}";passed=0
 try:
  with sync_playwright() as p:
   browser=p.chromium.launch(headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
   context=browser.new_context(viewport={"width":1440,"height":900},has_touch=False)
   context.route("https://fonts.googleapis.com/**",lambda route:route.abort())
   context.route("https://fonts.gstatic.com/**",lambda route:route.abort())
   context.route("https://media.base44.com/**",lambda route:route.abort())
   home=context.new_page();errors=[]
   home.on("pageerror",lambda error:errors.append(str(error)))
   home.goto(base+"/index.html",wait_until="domcontentloaded")
   home.wait_for_selector(".site-header",state="attached")
   home.wait_for_function("() => document.documentElement.classList.contains('motion-system-ready') && window.TokiMotion && document.querySelector('.gallery-card.motion-item')")
   assert home.locator(".site-header").evaluate("(node)=>node.classList.contains('is-auto-hidden') && node.inert"), "Homepage masthead must remain hidden and inert while the hero is in view"
   assert home.evaluate("typeof window.TokiMotion.closeDialog === 'function' && typeof window.TokiMotion.setMenuOpen === 'function'"), "Shared menu/dialog transition helpers are missing"
   assert home.locator(".motion-item").count() >= 10, "Shared motion system did not prepare enough homepage content"
   gallery_transition=home.locator(".gallery-card").first.evaluate("(el)=>getComputedStyle(el).transitionDuration")
   gallery_durations=[float(value.strip().removesuffix("s")) for value in gallery_transition.split(",")]
   assert any(abs(duration-0.313)<0.001 for duration in gallery_durations), (
    f"Gallery cards should retain the intended 313ms interaction transition, got {gallery_transition}"
   )

   lazy_render_state=home.evaluate("""() => {
    const selectors=[
     ".home-page .work-section",
     ".home-page .services-section", ".home-page .sessions-section",
     ".home-page .availability-section", ".home-page .process-section",
     ".home-page .about-section", ".home-page .equipment-section",
     ".home-page .contact-section", ".home-page .toki-assurance"
    ];
    return selectors.map(selector=>{
     const element=document.querySelector(selector);
     if(!element) return {selector,found:false};
     const style=getComputedStyle(element);
     return {
      selector,found:true,
      contentVisibility:style.contentVisibility,
      intrinsicSize:style.containIntrinsicSize
     };
    });
   }""")
   assert len(lazy_render_state)==9 and all(
    section["found"] and section["contentVisibility"]=="auto" and "px" in section["intrinsicSize"]
    for section in lazy_render_state
   ), f"Homepage off-screen rendering or intrinsic size reservation is incomplete: {lazy_render_state}"
   hero=home.locator(".hero-opening").bounding_box()
   home.mouse.move(hero["x"]+hero["width"]*.78,hero["y"]+hero["height"]*.3)
   home.wait_for_function("() => getComputedStyle(document.querySelector('.hero-photo')).translate !== 'none' && getComputedStyle(document.querySelector('.hero-photo')).translate !== '0px 0px'")
   passed+=1

   first=home.locator(".gallery-card:visible").first
   first_title=first.get_attribute("data-title")
   first.scroll_into_view_if_needed();first.click()
   dialog=home.locator("#lightbox")
   assert dialog.evaluate("(el)=>el.open"),"Gallery lightbox did not open"
   assert home.locator(".lightbox-caption strong").inner_text()==first_title
   home.locator(".lightbox-next").click()
   home.locator(".lightbox-next").click()
   third_full=home.locator(".gallery-card:visible").nth(2).get_attribute("data-full")
   third_title=home.locator(".gallery-card:visible").nth(2).get_attribute("data-title")
   home.wait_for_function("(expected)=>document.querySelector('.lightbox-image')?.getAttribute('src')===expected",arg=third_full)
   assert home.locator(".lightbox-caption strong").inner_text()==third_title,"Rapid next navigation applied a stale lightbox frame"
   home.keyboard.press("ArrowLeft")
   second_title=home.locator(".gallery-card:visible").nth(1).get_attribute("data-title")
   assert home.locator(".lightbox-caption strong").inner_text()==second_title,"Left arrow did not move to the previous image"
   home.keyboard.press("ArrowLeft")
   assert home.locator(".lightbox-caption strong").inner_text()==first_title,"Second left arrow did not return to the first image"
   assert home.locator(".lightbox-position").inner_text()=="01 / 04"
   home.locator(".lightbox-close").click()
   assert dialog.evaluate("(el)=>el.getAnimations().some(animation=>animation.playState==='running')"),"Lightbox exit transition did not start"
   home.wait_for_function("() => !document.querySelector('#lightbox').open")
   assert not dialog.evaluate("(el)=>el.open")
   passed+=1

   if home.locator(".filter-button").count() > 0:
     home.locator('.filter-button[data-filter="behind"]').click()
     home.wait_for_function("() => document.querySelectorAll('.gallery-card:not([hidden])').length===1")
     home.locator('.filter-button[data-filter="all"]').click()
     home.wait_for_function("() => document.querySelectorAll('.gallery-card:not([hidden])').length===4")
   passed+=1

   assert home.locator(".facebook-section").count()==0,"Retired social embed rail remains on the homepage"
   assert home.locator('a[href="https://www.facebook.com/tokisatsuiephotography/"]').count()>=1,"Official Facebook link was removed"
   assert home.locator('a[href="https://www.instagram.com/tokisatsuiephotography/"]').count()>=1,"Official Instagram link was removed"
   passed+=1

   assert home.locator("#inquiry-form").count()==0,"Homepage should not embed the booking form"
   assert home.locator('a.nav-contact[href="./booking.html"]').count()==1,"Homepage booking navigation should open the booking page"
   booking_page=context.new_page()
   booking_page.goto(base+"/booking.html",wait_until="domcontentloaded")
   name_field=booking_page.locator('input[name="name"]')
   name_field.fill("Motion QA");name_field.fill("")
   name_field.blur()
   assert name_field.evaluate("(el)=>el.matches(':user-invalid')"),"Booking page validation feedback did not activate"
   booking_page.close()
   passed+=1

   launcher=context.new_page()
   launcher.goto(base+"/index.html#sessions",wait_until="domcontentloaded")
   duo_card=launcher.locator('.package-card[data-session="Duo Session"]')
   duo_card.locator(".package-link").click()
   launcher.wait_for_function("""() => location.pathname.endsWith('/booking.html') && document.querySelector('select[name="session"]')?.value === "Duo Session" """)
   assert launcher.locator('select[name="session"]').input_value()=="Duo Session","Duo package was not carried into booking"
   launcher.goto(base+"/index.html#sessions",wait_until="domcontentloaded")
   portrait_card=launcher.locator('.package-card[data-session="Toki Portraits"]')
   portrait_card.locator(".package-link").focus()
   launcher.keyboard.press("Enter")
   launcher.wait_for_function("""() => location.pathname.endsWith('/booking.html') && document.querySelector('select[name="session"]')?.value === "Toki Portraits" """)
   assert launcher.locator('select[name="session"]').input_value()=="Toki Portraits","Keyboard package selection did not prefill booking"
   launcher.close()
   passed+=1

   home.evaluate("""() => {
     const scroller=document.scrollingElement;
     scroller.style.setProperty("scroll-behavior","auto","important");
     scroller.scrollTop=0;
   }""")
   home.set_viewport_size({"width":390,"height":844})
   home.wait_for_function("""() => {
     const hero = document.querySelector(".hero-opening");
     const header = document.querySelector(".site-header");
     const bounds = hero?.getBoundingClientRect();
     return Boolean(bounds && bounds.bottom > 1 && bounds.top < window.innerHeight &&
       header?.classList.contains("is-auto-hidden") && header.inert &&
       header.getAttribute("aria-hidden") === "true");
   }""", timeout=5000)
   # Keyboard users must be able to enter a masthead hidden by the homepage hero.
   # Reveal it on Tab keydown, before the browser performs the focus move.
   header=home.locator(".site-header")
   menu=home.locator(".menu-toggle")
   home.evaluate("""() => {
     document.activeElement?.blur();
     document.body.tabIndex=-1;
     document.body.focus();
   }""")
   assert header.evaluate("(node)=>node.classList.contains('is-auto-hidden') && node.inert")
   home.keyboard.press("Tab")
   if home.locator(".skip-link").count() > 0:
     home.wait_for_function("""() => {
       const header=document.querySelector(".site-header");
       const skip=document.querySelector(".skip-link");
       return document.activeElement===skip &&
         header?.getAttribute("aria-hidden")==="false" && !header.inert &&
         !header.classList.contains("is-auto-hidden");
     }""")
     home.keyboard.press("Tab")
   home.wait_for_function("""() => {
     const header=document.querySelector(".site-header");
     const brand=document.querySelector(".site-header .brand");
     const h=header?.getBoundingClientRect();
     return document.activeElement===brand && h && h.top>=-1 && h.top<=1 &&
       header?.getAttribute("aria-hidden")==="false" && !header.inert &&
       !header.classList.contains("is-auto-hidden");
   }""")
   home.keyboard.press("Tab")
   home.wait_for_function("""() => {
     const header=document.querySelector(".site-header");
     const toggle=document.querySelector(".menu-toggle");
     const h=header?.getBoundingClientRect();
     const style=toggle ? getComputedStyle(toggle) : null;
     return document.activeElement===toggle && h && h.top>=-1 && h.top<=1 &&
       style && style.display!=="none" && style.visibility==="visible" &&
       Number(style.opacity)>0 && toggle.getClientRects().length>0 &&
       header?.getAttribute("aria-hidden")==="false" && !header.inert;
   }""")
   home.keyboard.press("Enter")
   home.wait_for_function("""() => {
     const header=document.querySelector(".site-header");
     const nav=document.querySelector(".primary-nav");
     const h=header?.getBoundingClientRect(), n=nav?.getBoundingClientRect();
     return nav?.classList.contains("is-open") &&
       header?.getAttribute("aria-hidden")==="false" && !header.inert &&
       !header.classList.contains("is-auto-hidden") &&
       h && n && h.top>=-1 && h.top<=1 && n.top>=h.bottom-1;
   }""")
   home.keyboard.press("Escape")
   home.wait_for_function("() => !document.querySelector('.primary-nav').classList.contains('is-open')")
   home.evaluate("document.activeElement?.blur(); window.TokiMotion.setHeaderVisible(false)")
   home.wait_for_function("() => document.querySelector('.site-header').classList.contains('is-auto-hidden')")
   home.evaluate("""() => {
     const hero=document.querySelector(".hero-opening");
     const scroller=document.scrollingElement;
     scroller.style.setProperty("scroll-behavior","auto","important");
     scroller.scrollTop=Math.max(0,window.scrollY+hero.getBoundingClientRect().bottom+80);
   }""")
   home.wait_for_timeout(120)
   assert home.locator(".hero-opening").evaluate("(node)=>node.getBoundingClientRect().bottom<0"), "Hero must clear the viewport before opening the mobile menu"
   # Reveal the masthead through a real upward scroll after the hero clears.
   home.evaluate("""() => {
     const scroller=document.scrollingElement;
     scroller.scrollTop=Math.max(0,scroller.scrollTop-12);
   }""")
   home.wait_for_function("""() => {
     const header=document.querySelector(".site-header");
     const bounds=header?.getBoundingClientRect();
     return header && bounds && bounds.top>=-1 && bounds.top<=1 &&
       !header.classList.contains("is-auto-hidden") &&
       header.getAttribute("aria-hidden")==="false" && !header.inert &&
       !header.getAnimations().some(animation=>animation.playState==="running");
   }""")
   header_box=home.locator(".site-header").bounding_box()
   assert header_box and -1<=header_box["y"]<=1, f"Header did not reveal after hero exit: {header_box}"
   menu=home.locator(".menu-toggle")
   home.wait_for_function("""() => {
     const toggle=document.querySelector(".menu-toggle");
     const style=toggle && getComputedStyle(toggle);
     return toggle && style && style.display!=="none" &&
       style.visibility==="visible" && Number(style.opacity)>0 &&
       toggle.getClientRects().length>0;
   }""")
   menu.click()
   home.wait_for_function("""() => {
     const header=document.querySelector(".site-header");
     const nav=document.querySelector(".primary-nav");
     return header && nav && nav.classList.contains("is-open") &&
       getComputedStyle(nav).display!=="none" &&
       document.querySelector(".menu-toggle")?.getAttribute("aria-expanded")==="true";
   }""")
   drawer=home.locator(".primary-nav")
   # The shared motion helper cancels finished WAAPI animations, so wait for
   # the panel and its staggered links to settle instead of sampling mid-entry.
   home.wait_for_function("""() => {
     const nav=document.querySelector(".primary-nav");
     if(!nav) return false;
     const animations=[
       ...nav.getAnimations(),
       ...Array.from(nav.querySelectorAll("a")).flatMap(link=>link.getAnimations())
     ];
     return animations.every(animation=>animation.playState!=="running");
   }""")
   drawer_state=drawer.evaluate("""nav => {
     const header=document.querySelector(".site-header");
     const h=header.getBoundingClientRect(), n=nav.getBoundingClientRect();
     const first=nav.querySelector("a")?.getBoundingClientRect();
     const style=getComputedStyle(nav);
     return {
       position:style.position, overflowY:style.overflowY,
       top:n.top, bottom:n.bottom, left:n.left, right:n.right,
       headerBottom:h.bottom, headerLeft:h.left, headerRight:h.right,
       firstTop:first?.top, firstBottom:first?.bottom,
       scrollHeight:nav.scrollHeight, clientHeight:nav.clientHeight
     };
   }""")
   header_overflow=home.locator(".site-header").evaluate("(node)=>getComputedStyle(node).overflowX+\",\"+getComputedStyle(node).overflowY")
   assert header_overflow=="visible,visible", f"Mobile header must not clip its absolute navigation drawer: {header_overflow}"
   assert drawer_state["position"]=="absolute", f"Mobile drawer must be anchored to the header, got {drawer_state}"
   assert drawer_state["overflowY"] in ("auto","scroll"), f"Mobile drawer must scroll within its viewport, got {drawer_state}"
   assert drawer_state["top"]>=drawer_state["headerBottom"]-1, f"Mobile drawer overlaps the header after its entrance transition: {drawer_state}"
   assert drawer_state["left"]<=drawer_state["headerLeft"]+1 and drawer_state["right"]>=drawer_state["headerRight"]-1, f"Mobile drawer does not span the header: {drawer_state}"
   assert drawer_state["firstTop"]>=drawer_state["top"]-1 and drawer_state["firstBottom"]<=drawer_state["bottom"]+1, f"First navigation link is clipped: {drawer_state}"
   quick_cta_state=home.locator(".mobile-cta").evaluate("""element=>{
     const style=getComputedStyle(element);
     return {width:element.getBoundingClientRect().width,opacity:style.opacity,visibility:style.visibility,pointerEvents:style.pointerEvents};
   }""")
   assert quick_cta_state["width"]<=210, f"Mobile CTA should remain compact: {quick_cta_state}"
   assert quick_cta_state["opacity"]=="0" and quick_cta_state["visibility"]=="hidden" and quick_cta_state["pointerEvents"]=="none", f"Sticky controls must not overlap an open mobile drawer: {quick_cta_state}"
   icon_transform=home.locator(".menu-toggle span").first.evaluate("(el)=>getComputedStyle(el).transform")
   assert icon_transform != "none", "Mobile menu icon did not enter its open state"
   home.keyboard.press("Escape")
   assert menu.get_attribute("aria-expanded")=="false"
   home.wait_for_function("() => !document.querySelector('.primary-nav').classList.contains('is-open')")
   # A short phone viewport must keep the complete menu reachable through its own scroll region.
   home.set_viewport_size({"width":390,"height":280})
   menu.click()
   home.wait_for_function("""() => {
     const header=document.querySelector(".site-header");
     const nav=document.querySelector(".primary-nav");
     const h=header?.getBoundingClientRect(), n=nav?.getBoundingClientRect();
     return nav?.classList.contains("is-open") &&
       header?.getAttribute("aria-hidden")==="false" && !header.inert &&
       !header.classList.contains("is-auto-hidden") &&
       h && n && h.top>=-1 && h.top<=1 && n.top>=h.bottom-1;
   }""")
   home.wait_for_function("""() => {
     const nav=document.querySelector(".primary-nav");
     if(!nav) return false;
     const animations=[
       ...nav.getAnimations(),
       ...Array.from(nav.querySelectorAll("a")).flatMap(link=>link.getAnimations())
     ];
     return animations.every(animation=>animation.playState!=="running");
   }""")
   link_metrics=drawer.evaluate("""nav=>{
     const style=getComputedStyle(nav);
     const links=Array.from(nav.querySelectorAll("a"));
     return {
       count:links.length,
       heights:links.map(a=>a.getBoundingClientRect().height),
       tops:links.map(a=>a.getBoundingClientRect().top),
       linkStyles:links.map(a=>({className:a.className,position:getComputedStyle(a).position,top:getComputedStyle(a).top,transform:getComputedStyle(a).transform,translate:getComputedStyle(a).translate,display:getComputedStyle(a).display,flex:getComputedStyle(a).flex,margin:getComputedStyle(a).margin,offsetTop:a.offsetTop,offsetHeight:a.offsetHeight,offsetParent:a.offsetParent?.tagName,parent:a.parentElement?.tagName,animations:a.getAnimations().map(x=>({state:x.playState,time:x.currentTime}))})),
       navBox:(()=>{const r=nav.getBoundingClientRect();return {top:r.top,bottom:r.bottom,transform:style.transform,scrollTop:nav.scrollTop,scrollHeight:nav.scrollHeight,clientHeight:nav.clientHeight}})(),
       headerBox:(()=>{const h=document.querySelector(".site-header"),r=h.getBoundingClientRect(),s=getComputedStyle(h);return {top:r.top,bottom:r.bottom,transform:s.transform,className:h.className,ariaHidden:h.getAttribute("aria-hidden"),inert:h.inert}})(),
       overflowY:style.overflowY,
       flexDirection:style.flexDirection,
       justifyContent:style.justifyContent
     };
   }""")
   assert link_metrics["count"]==7, f"Mobile navigation must retain all seven destinations: {link_metrics}"
   assert link_metrics["flexDirection"]=="column", f"Mobile navigation must stack links vertically: {link_metrics}"
   assert link_metrics["justifyContent"]=="flex-start", f"Mobile navigation must start at the top edge, not distribute overflow above the drawer: {link_metrics}"
   assert link_metrics["tops"][0]>=drawer.evaluate("nav=>nav.getBoundingClientRect().top")-1, f"First mobile link begins above the drawer: {link_metrics}"
   assert all(height>=48 for height in link_metrics["heights"]), f"Mobile navigation links must retain 48px touch targets: {link_metrics}"
   assert all(link_metrics["tops"][i+1]>=link_metrics["tops"][i]+link_metrics["heights"][i]-1 for i in range(6)), f"Mobile navigation links overlap or are out of vertical order: {link_metrics}"
   assert link_metrics["overflowY"] in ("auto","scroll"), f"Short-screen menu is not scrollable: {link_metrics}"
   short_state=drawer.evaluate("nav=>({overflowY:getComputedStyle(nav).overflowY,scrollHeight:nav.scrollHeight,clientHeight:nav.clientHeight,maxHeight:getComputedStyle(nav).maxHeight})")
   assert short_state["overflowY"] in ("auto","scroll"), f"Short mobile drawer must own its scroll region: {short_state}"
   assert short_state["scrollHeight"]>short_state["clientHeight"], f"Short mobile viewport must cause natural drawer overflow: {short_state}; link_metrics={link_metrics}"
   last_link=drawer.locator("a").last
   last_link.scroll_into_view_if_needed()
   assert last_link.is_visible(), "Last navigation link is not reachable inside a short mobile drawer"
   assert drawer.evaluate("nav=>nav.scrollTop>0"), "Navigation scroll did not stay inside the drawer"
   home.keyboard.press("Escape")
   home.wait_for_function("() => !document.querySelector('.primary-nav').classList.contains('is-open')")
   menu.click()
   home.wait_for_function("() => document.querySelector('.primary-nav').classList.contains('is-open')")
   assert drawer.evaluate("nav=>nav.scrollTop===0"), "Reopened mobile navigation must reset to the first item"

   home.keyboard.press("Escape")
   home.wait_for_function("() => !document.querySelector('.primary-nav').classList.contains('is-open')")
   menu.click()
   home.evaluate("document.querySelector('.hero-opening').dispatchEvent(new MouseEvent('click',{bubbles:true}))")
   assert menu.get_attribute("aria-expanded")=="false","Outside click did not close mobile navigation"
   home.wait_for_function("() => !document.querySelector('.primary-nav').classList.contains('is-open')")
   passed+=1

   reduced=context.new_page();reduced.emulate_media(reduced_motion="reduce")
   reduced.goto(base+"/index.html",wait_until="domcontentloaded");reduced.wait_for_timeout(100)
   reduced.wait_for_function("() => document.documentElement.classList.contains('motion-system-ready')")
   reduced_opacity=reduced.locator(".gallery-card").first.evaluate("(el)=>getComputedStyle(el).opacity")
   assert reduced_opacity == "1", "Reduced-motion mode left a content card hidden"
   reduced_state=reduced.locator(".hero-photo").evaluate("(el)=>getComputedStyle(el).transition")
   assert "0s" in reduced_state or reduced_state.startswith("none"),"Reduced-motion preference did not disable hero parallax transition"
   reduced.close();home.close();passed+=1

   archive=context.new_page();archive_errors=[]
   archive.on("pageerror",lambda error:archive_errors.append(str(error)))
   archive.route("**/media-library.json*",lambda route:route.fulfill(status=200,content_type="application/json",body=json.dumps(FIXTURE)))
   archive.goto(base+"/library.html",wait_until="domcontentloaded")
   archive.wait_for_selector(".album-card")
   assert archive.locator("#archive-static-note").count()==0, "Obsolete archive preparation note is still present"
   archive.wait_for_function("() => document.querySelector('.album-card')?.classList.contains('motion-item')")
   assert archive.locator(".album-card.motion-item").count() >= 1, "Archive cards were not enrolled in shared motion"
   card=archive.locator(".album-card").first;card.click()
   album_dialog=archive.locator("#album-dialog")
   # Shared-element View Transitions commit the dialog update on the next frame.
   archive.wait_for_function(
    "() => { const dialog = document.querySelector('#album-dialog'); return dialog?.open && getComputedStyle(dialog).display !== 'none'; }",
    timeout=1500
   )
   assert album_dialog.evaluate("(el)=>el.open"),"Album dialog did not open"
   credit=archive.locator("#album-dialog-credits")
   assert credit.is_visible(), "Aurora Reverie cosplayer credit should be visible in its album viewer"
   credit_link=credit.locator("a")
   assert credit_link.inner_text()=="Aurora Reverie ↗" and credit_link.get_attribute("href")=="https://www.facebook.com/share/1T4NAfqwo8/", "Aurora Reverie Facebook link is incorrect"
   assert credit_link.get_attribute("target")=="_blank" and "noopener" in credit_link.get_attribute("rel"), "Cosplayer link must open safely in a new tab"
   archive.wait_for_function("""() => Array.from(document.querySelectorAll("#album-media-rail img")).slice(0,2).every(image=>image.complete && image.naturalWidth>0 && image.naturalHeight>0 && image.style.width.endsWith("px") && image.style.height.endsWith("px"))""")
   def assert_original_image_fits(index:int)->None:
    dimensions=archive.locator("#album-media-rail img").nth(index).evaluate("""image=>{
      const imageRect=image.getBoundingClientRect();
      const stageRect=image.closest(".album-frame-media").getBoundingClientRect();
      return {naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight,width:imageRect.width,height:imageRect.height,stageWidth:stageRect.width,stageHeight:stageRect.height,objectFit:getComputedStyle(image).objectFit};
    }""")
    naturalRatio=dimensions["naturalWidth"]/dimensions["naturalHeight"]
    renderedRatio=dimensions["width"]/dimensions["height"]
    assert abs(naturalRatio-renderedRatio)<0.015, f"Original image aspect ratio was changed: {dimensions}"
    assert dimensions["width"]<=dimensions["stageWidth"]+1 and dimensions["height"]<=dimensions["stageHeight"]+1, f"Original image exceeds the available viewer area: {dimensions}"
    assert dimensions["objectFit"]=="contain", f"Viewer must preserve the complete original image: {dimensions}"
   assert_original_image_fits(0)
   assert_original_image_fits(1)
   archive.set_viewport_size({"width":390,"height":844})
   archive.wait_for_function("""() => Array.from(document.querySelectorAll("#album-media-rail img")).slice(0,2).every(image=>image.style.width.endsWith("px") && image.style.height.endsWith("px") && image.getBoundingClientRect().height<=image.closest(".album-frame-media").clientHeight+1)""")
   assert_original_image_fits(0)
   assert_original_image_fits(1)
   archive.set_viewport_size({"width":1440,"height":900})
   archive.keyboard.press("End")
   archive.wait_for_function("() => document.querySelector('#album-dialog-position').textContent==='03 / 03'")
   archive.keyboard.press("Home")
   archive.wait_for_function("() => document.querySelector('#album-dialog-position').textContent==='01 / 03'")
   archive.locator(".album-dialog-close").click()
   assert album_dialog.evaluate("(el)=>el.getAnimations().some(animation=>animation.playState==='running')"),"Album dialog exit transition did not start"
   archive.wait_for_function("() => !document.querySelector('#album-dialog').open")
   assert not album_dialog.evaluate("(el)=>el.open")
   assert card.evaluate("(el)=>el===document.activeElement"),"Album dialog did not restore focus to its launch card"
   archive.set_viewport_size({"width":390,"height":844})
   # The archive is an interior page: return to the top and let the production
   # scroll controller reveal the masthead naturally before testing the hit target.
   archive.evaluate("""() => {
       const scroller = document.scrollingElement;
       scroller.style.setProperty("scroll-behavior", "auto", "important");
       scroller.scrollTop = 0;
   }""")
   archive.wait_for_function("""() => {
       const header = document.querySelector(".site-header");
       return window.scrollY <= 1 && header &&
           !header.classList.contains("is-auto-hidden") &&
           !header.classList.contains("is-initial-hidden") &&
           header.getAttribute("aria-hidden") === "false" && !header.inert &&
           !header.getAnimations().some(animation => animation.playState === "running");
   }""")
   menu_hit=archive.locator(".menu-toggle").evaluate("""button => {
       const rect=button.getBoundingClientRect();
       const target=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
       return {accepted:target===button||button.contains(target),target:target?.className||target?.tagName};
   }""")
   assert menu_hit["accepted"], f"Archive masthead is occluded by {menu_hit['target']}"
   archive.locator(".menu-toggle").click()
   assert archive.locator(".menu-toggle").get_attribute("aria-expanded")=="true"
   archive.keyboard.press("Escape")
   assert archive.locator(".menu-toggle").get_attribute("aria-expanded")=="false"
   assert not archive_errors,"Archive JavaScript errors: "+"; ".join(archive_errors)
   passed+=1
   browser.close()
  print(f"PASS TOKI SATSUEI adaptive interaction QA: {passed} interaction groups.")
 finally:
  server.shutdown();server.server_close();thread.join(timeout=2)

if __name__=="__main__":main()
