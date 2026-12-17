(function(){
var dir=File($.fileName).parent.fsName, meta=META, fps=meta[3], duration=meta[2]/fps;
app.beginUndoGroup("BB Studio");
try{
 if(!app.project)app.newProject();
 var comp=app.project.items.addComp("BB "+File($.fileName).parent.name,meta[0],meta[1],1,duration,fps);
 function footage(path,seq){
 var opt=new ImportOptions(File(dir+path));opt.sequence=seq;
 var item=app.project.importFile(opt);if(seq)item.mainSource.conformFrameRate=fps;
 return comp.layers.add(item);}
 footage("/plate.mp4",false);footage("/ROTO/1001.png",true).enabled=false;
 var c=File(dir+"/tracks.csv");c.open("r");var cols=c.readln().split(","),points=[];
 for(var k=1;k<cols.length;k+=2){var a=comp.layers.addNull(duration);a.name=cols[k].replace(/_x$/,"");points.push(a.property("ADBE Transform Group").property("ADBE Position"));}
 while(!c.eof){var row=c.readln().split(",");if(row.length!=cols.length)continue;
 for(var j=0;j<points.length;j++)points[j].setValueAtTime(Number(row[0])/fps,[Number(row[2*j+1]),Number(row[2*j+2])]);}
 c.close();comp.openInViewer();
}catch(e){alert(e.toString());}finally{app.endUndoGroup();}
})();
