import re,json,gzip,base64,os
root="/home/p15/development/projects/dienstplaner/design/referenz"
for src,tag in [("CENTRIC _ Neues Design.html","hell"),("CENTRIC _ Neues Design(1).html","dunkel")]:
    t=open(os.path.join(root,src),encoding="utf8").read()
    p={m.group(1):m.group(2) for m in re.finditer(r'<script type="__bundler/(\w+)">(.*?)</script>',t,re.S)}
    man=json.loads(p["manifest"]); tpl=json.loads(p["template"])
    titles=re.findall(r'<h2>(.*?)<\\?/h2><iframe src="about:blank#([0-9a-f-]+)" title="[^"]*" width="(\d+)" height="(\d+)"',tpl)
    out=os.path.join(root,"ansichten",tag); os.makedirs(out,exist_ok=True)
    for i,(title,uid,w,h) in enumerate(titles):
        e=man[uid]; d=base64.b64decode(e["data"])
        if e.get("compressed") in (True,"True"): d=gzip.decompress(d)
        name=f"{i:02d}_{re.sub(r'[^A-Za-z0-9äöüÄÖÜß]+','_',title).strip('_')}_{w}x{h}.html"
        open(os.path.join(out,name),"wb").write(d)
    print(tag,len(titles))
