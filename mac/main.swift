import AppKit

let app = NSApplication.shared
let agents = App()
app.delegate = agents
app.setActivationPolicy(.regular)
app.run()
