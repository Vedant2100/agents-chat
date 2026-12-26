navigator.mediaDevices.getUserMedia({audio:true}).then(s=>{
  s.getTracks().forEach(t=>t.stop());close();
},()=>{document.getElementById('p').textContent='The microphone is blocked. Allow it from the icon in the address bar, then reload this page.'});
