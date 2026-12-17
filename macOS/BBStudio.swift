import Cocoa
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let root = Bundle.main.bundleURL.deletingLastPathComponent()
var folder = root.appendingPathComponent("Studio", isDirectory:true)
func alert(_ s:String){
 let a=NSAlert();a.messageText="BB Studio";a.informativeText=s;a.runModal()
}
let manager=FileManager.default
func available()->Bool {
 return (try? Data(contentsOf:folder.appendingPathComponent("studio.py"))) != nil
}
if !available() {
 app.activate(ignoringOtherApps:true)
 let p=NSOpenPanel();p.directoryURL=root;p.canChooseDirectories=true;p.canChooseFiles=false;p.message="BB Studio.app 옆의 Studio 폴더를 선택해 주세요.";p.prompt="작업 폴더 열기"
 guard p.runModal() == .OK,let url=p.url else {exit(0)}
 folder=url
}
guard available() else {alert("Studio 폴더 안에서 studio.py를 찾지 못했습니다.");exit(1)}
let task=Process()
task.executableURL=folder.deletingLastPathComponent().appendingPathComponent(".venv/bin/python");task.arguments=["-B",folder.appendingPathComponent("studio.py").path];task.currentDirectoryURL=folder
let log=folder.appendingPathComponent("app.log")
manager.createFile(atPath:log.path,contents:nil)
if let handle=try? FileHandle(forWritingTo:log){task.standardOutput=handle;task.standardError=handle}
do {try task.run();task.waitUntilExit();if task.terminationStatus != 0 {alert("앱 시작에 실패했습니다. run.command를 열어 주세요.")}}catch{alert(error.localizedDescription)}
