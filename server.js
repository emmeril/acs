const express = require('express');
const bodyParser = require('body-parser');
const xml2js = require('xml2js');
const xmlbuilder = require('xmlbuilder');
const basicAuth = require('basic-auth');
const http = require('http');

const app = express();
const PORT = process.env.PORT || 7854;

// ========== KONFIGURASI SERVER ==========
const ACS_CONFIG = {
  // Username dan password untuk autentikasi ke ACS server
  username: 'acsadmin',
  password: 'acspass123',
  
  // Informasi server
  serverName: 'Emmeril ACS Server',
  adminEmail: 'admin@emmeril.com',
  
  // Konfigurasi WiFi - OPEN NETWORK (NO SECURITY)
  wifi: {
    ssid: 'Emmeril@Hotspot',
    security: 'None', // WiFi open tanpa security
    encryption: 'None'
  },
  
  // Konfigurasi jaringan
  network: {
    lanIp: '192.168.1.1',
    subnetMask: '255.255.255.0',
    dhcpEnabled: false, // DHCP Server disabled
    dhcpStartIp: '192.168.1.100',
    dhcpEndIp: '192.168.1.200',
    dhcpLeaseTime: '86400'
  },
  
  // Connection Request Configuration
  connectionRequest: {
    // URL yang digunakan ONT/ONU untuk menerima perintah dari ACS
    // Biasanya fixed di perangkat, tidak bisa diubah
    url: 'http://0.0.0.0:58000', // URL default yang digunakan ONT/ONU
    username: 'acsadmin',
    password: 'acspass123'
  }
};

// ========== MIDDLEWARE ==========
app.use(bodyParser.text({ type: 'text/xml' }));
app.use(bodyParser.urlencoded({ extended: true }));

// Middleware untuk logging
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} - ${req.ip}`);
  next();
});

// Middleware untuk Basic Authentication
const authenticate = (req, res, next) => {
  const credentials = basicAuth(req);
  
  if (!credentials) {
    console.log('❌ No credentials provided');
    res.set('WWW-Authenticate', 'Basic realm="ACS Server"');
    return res.status(401).send('Authentication required');
  }
  
  const { name, pass } = credentials;
  
  if (name === ACS_CONFIG.username && pass === ACS_CONFIG.password) {
    console.log(`✅ Authenticated: ${name}`);
    next();
  } else {
    console.log(`❌ Invalid credentials: ${name}:${pass}`);
    res.set('WWW-Authenticate', 'Basic realm="ACS Server"');
    return res.status(401).send('Invalid username or password');
  }
};

// XML Parser
const parser = new xml2js.Parser({ 
  explicitArray: false, 
  ignoreAttrs: false,
  trim: true,
  normalize: true
});

// Store connected devices
const connectedDevices = new Map();

// ========== DEVICE MODEL ==========
class Device {
  constructor(data) {
    this.serialNumber = data.SerialNumber || '';
    this.manufacturer = data.Manufacturer || '';
    this.model = data.Model || '';
    this.oui = data.OUI || '';
    this.productClass = data.ProductClass || '';
    this.ipAddress = data.IPAddress || '';
    this.macAddress = data.MACAddress || '';
    this.softwareVersion = data.SoftwareVersion || '';
    this.hardwareVersion = data.HardwareVersion || '';
    this.connectionRequestUser = data.ConnectionRequestUsername || '';
    this.connectionRequestPassword = data.ConnectionRequestPassword || '';
    this.lastInform = new Date();
  }

  isZTE() {
    const manuf = (this.manufacturer || '').toLowerCase();
    const oui = (this.oui || '').toLowerCase();
    const model = (this.model || '').toLowerCase();
    return manuf.includes('zte') || 
           oui.includes('0019c6') || 
           oui.includes('bcaec5') ||
           model.includes('zte') ||
           manuf.includes('中兴');
  }

  isHuawei() {
    const manuf = (this.manufacturer || '').toLowerCase();
    const oui = (this.oui || '').toLowerCase();
    const model = (this.model || '').toLowerCase();
    return manuf.includes('huawei') || 
           oui.includes('00e0fc') || 
           oui.includes('1c1d67') ||
           oui.includes('4c1fcc') ||
           model.includes('huawei');
  }

  getConfigType() {
    if (this.isZTE()) return 'zte';
    if (this.isHuawei()) return 'huawei';
    return 'generic';
  }
}

// ========== CONFIG GENERATOR ==========
class ConfigGenerator {
  // Generate config untuk Huawei dengan WiFi OPEN
  static generateHuaweiConfig(serialNumber, ipAddress) {
    const timestamp = new Date().toISOString();
    const serverUrl = `http://${ipAddress}:${PORT}/acs`;
    
    const config = xmlbuilder.create('config', { version: '1.0', encoding: 'UTF-8' })
      .att('version', '1.0')
      .att('xmlns', 'http://www.huawei.com/ACS/Server')
      .ele('Device')
        .ele('System')
          .ele('DeviceID', serialNumber).up()
          .ele('SoftwareVersion', 'V500R019C10').up()
          .ele('HardwareVersion', 'VER.B').up()
          .ele('Manufacturer', 'Huawei').up()
          .ele('Model', 'HG8245H').up()
        .up()
        .ele('Management')
          .ele('ACS')
            .ele('URL', serverUrl).up()
            .ele('Username', ACS_CONFIG.username).up()
            .ele('Password', ACS_CONFIG.password).up()
            .ele('PeriodicInformEnable', '1').up()
            .ele('PeriodicInformInterval', '3600').up()
            .ele('PeriodicInformTime', '').up()
            .ele('ConnectionRequestURL', ACS_CONFIG.connectionRequest.url).up()
            .ele('ConnectionRequestUsername', ACS_CONFIG.connectionRequest.username).up()
            .ele('ConnectionRequestPassword', ACS_CONFIG.connectionRequest.password).up()
            .ele('CPEInterface', 'LAN').up()
          .up()
        .up()
        .ele('Services')
          .ele('WLAN')
            .ele('SSID')
              .ele('Index', '1').up()
              .ele('Enable', 'true').up()
              .ele('SSID', ACS_CONFIG.wifi.ssid).up()
              .ele('Hide', 'false').up()
              // WIFI OPEN - NO SECURITY
              .ele('Security')
                .ele('Mode', 'None').up() // None for open network
                .ele('WEPEncryption', 'None').up()
                .ele('WEPKeyIndex', '1').up()
              .up()
            .up()
          .up()
          .ele('DHCP')
            .ele('Server')
              .ele('Enable', 'false').up() // DHCP Server disabled
              .ele('IPPool')
                .ele('StartIP', ACS_CONFIG.network.dhcpStartIp).up()
                .ele('EndIP', ACS_CONFIG.network.dhcpEndIp).up()
                .ele('SubnetMask', ACS_CONFIG.network.subnetMask).up()
                .ele('LeaseTime', ACS_CONFIG.network.dhcpLeaseTime).up()
              .up()
            .up()
            .ele('LAN')
              .ele('IPAddress', ACS_CONFIG.network.lanIp).up()
              .ele('SubnetMask', ACS_CONFIG.network.subnetMask).up()
            .up()
          .up()
        .up()
        .ele('Time', timestamp).up()
      .end({ pretty: true });

    return config;
  }

  // Generate config untuk ZTE dengan WiFi OPEN
  static generateZTEConfig(serialNumber, ipAddress) {
    const timestamp = new Date().toISOString();
    const serverUrl = `http://${ipAddress}:${PORT}/acs`;
    
    const config = xmlbuilder.create('ZTE', { version: '1.0', encoding: 'UTF-8' })
      .att('version', '1.0')
      .ele('Object')
        .att('name', 'Device')
        .ele('Object')
          .att('name', 'InternetGatewayDevice')
          .ele('Object')
            .att('name', 'ManagementServer')
            .ele('Parameter')
              .att('name', 'URL')
              .att('value', serverUrl)
            .up()
            .ele('Parameter')
              .att('name', 'Username')
              .att('value', ACS_CONFIG.username)
            .up()
            .ele('Parameter')
              .att('name', 'Password')
              .att('value', ACS_CONFIG.password)
            .up()
            .ele('Parameter')
              .att('name', 'PeriodicInformEnable')
              .att('value', '1')
            .up()
            .ele('Parameter')
              .att('name', 'PeriodicInformInterval')
              .att('value', '3600')
            .up()
            .ele('Parameter')
              .att('name', 'ConnectionRequestURL')
              .att('value', ACS_CONFIG.connectionRequest.url)
            .up()
            .ele('Parameter')
              .att('name', 'ConnectionRequestUsername')
              .att('value', ACS_CONFIG.connectionRequest.username)
            .up()
            .ele('Parameter')
              .att('name', 'ConnectionRequestPassword')
              .att('value', ACS_CONFIG.connectionRequest.password)
            .up()
          .up()
          .ele('Object')
            .att('name', 'LANDevice')
            .ele('Object')
              .att('name', 'LANHostConfigManagement')
              .ele('Parameter')
                .att('name', 'DHCPServerEnable')
                .att('value', '0') // DHCP Server disabled
              .up()
              .ele('Parameter')
                .att('name', 'MinAddress')
                .att('value', ACS_CONFIG.network.dhcpStartIp)
              .up()
              .ele('Parameter')
                .att('name', 'MaxAddress')
                .att('value', ACS_CONFIG.network.dhcpEndIp)
              .up()
              .ele('Parameter')
                .att('name', 'SubnetMask')
                .att('value', ACS_CONFIG.network.subnetMask)
              .up()
              .ele('Parameter')
                .att('name', 'DHCPLeaseTime')
                .att('value', ACS_CONFIG.network.dhcpLeaseTime)
              .up()
              .ele('Parameter')
                .att('name', 'LANIPAddress')
                .att('value', ACS_CONFIG.network.lanIp)
              .up()
            .up()
          .up()
          .ele('Object')
            .att('name', 'WLANConfiguration')
            .ele('Object')
              .att('name', 'SSID1')
              .ele('Parameter')
                .att('name', 'SSID')
                .att('value', ACS_CONFIG.wifi.ssid)
              .up()
              // WIFI OPEN CONFIGURATION
              .ele('Parameter')
                .att('name', 'BeaconType')
                .att('value', 'Basic') // Basic untuk open network
              .up()
              .ele('Parameter')
                .att('name', 'BasicEncryptionModes')
                .att('value', 'None') // None untuk open network
              .up()
              .ele('Parameter')
                .att('name', 'WPAAuthenticationMode')
                .att('value', 'None')
              .up()
              .ele('Parameter')
                .att('name', 'WPAEncryptionModes')
                .att('value', 'None')
              .up()
              // NO PRE-SHARED KEY (open network)
              .ele('Parameter')
                .att('name', 'PreSharedKey')
                .att('value', '')
              .up()
              .ele('Parameter')
                .att('name', 'Enable')
                .att('value', '1')
              .up()
            .up()
          .up()
        .up()
      .up()
      .ele('TimeStamp', timestamp).up()
      .end({ pretty: true });

    return config;
  }

  // Generate generic TR-069 Inform Response
  static generateInformResponse(deviceInfo) {
    const response = xmlbuilder.create('soap-env:Envelope', { version: '1.0', encoding: 'UTF-8' })
      .att('xmlns:soap-env', 'http://schemas.xmlsoap.org/soap/envelope/')
      .att('xmlns:soap-enc', 'http://schemas.xmlsoap.org/soap/encoding/')
      .att('xmlns:xsi', 'http://www.w3.org/2001/XMLSchema-instance')
      .att('xmlns:xsd', 'http://www.w3.org/2001/XMLSchema')
      .att('xmlns:cwmp', 'urn:dslforum-org:cwmp-1-2')
      .ele('soap-env:Header')
        .ele('cwmp:ID', { 'soap-env:mustUnderstand': '1' }, 'ACS_INFORM_RESPONSE')
      .up()
      .ele('soap-env:Body')
        .ele('cwmp:InformResponse')
          .ele('MaxEnvelopes', '1')
        .up()
      .up()
      .end({ pretty: true });

    return response;
  }

  // Generate SetParameterValues untuk mengirim config ke device
  static generateSetParameterValues(deviceInfo, deviceType) {
    const timestamp = new Date().toISOString();
    
    let params = [];
    
    if (deviceType === 'huawei') {
      params = [
        { name: 'InternetGatewayDevice.ManagementServer.URL', value: `http://${deviceInfo.acsIp}:${PORT}/acs` },
        { name: 'InternetGatewayDevice.ManagementServer.Username', value: ACS_CONFIG.username },
        { name: 'InternetGatewayDevice.ManagementServer.Password', value: ACS_CONFIG.password },
        { name: 'InternetGatewayDevice.ManagementServer.ConnectionRequestURL', value: ACS_CONFIG.connectionRequest.url },
        { name: 'InternetGatewayDevice.ManagementServer.ConnectionRequestUsername', value: ACS_CONFIG.connectionRequest.username },
        { name: 'InternetGatewayDevice.ManagementServer.ConnectionRequestPassword', value: ACS_CONFIG.connectionRequest.password },
        { name: 'InternetGatewayDevice.ManagementServer.PeriodicInformEnable', value: '1' },
        { name: 'InternetGatewayDevice.ManagementServer.PeriodicInformInterval', value: '3600' },
        // WiFi Configuration - OPEN
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID', value: ACS_CONFIG.wifi.ssid },
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.Enable', value: '1' },
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.BeaconType', value: 'Basic' },
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.BasicEncryptionModes', value: 'None' },
        // DHCP Disabled
        { name: 'InternetGatewayDevice.LANDevice.1.LANHostConfigManagement.DHCPServerEnable', value: '0' }
      ];
    } else if (deviceType === 'zte') {
      params = [
        { name: 'InternetGatewayDevice.ManagementServer.URL', value: `http://${deviceInfo.acsIp}:${PORT}/acs` },
        { name: 'InternetGatewayDevice.ManagementServer.Username', value: ACS_CONFIG.username },
        { name: 'InternetGatewayDevice.ManagementServer.Password', value: ACS_CONFIG.password },
        { name: 'InternetGatewayDevice.ManagementServer.ConnectionRequestURL', value: ACS_CONFIG.connectionRequest.url },
        { name: 'InternetGatewayDevice.ManagementServer.ConnectionRequestUsername', value: ACS_CONFIG.connectionRequest.username },
        { name: 'InternetGatewayDevice.ManagementServer.ConnectionRequestPassword', value: ACS_CONFIG.connectionRequest.password },
        { name: 'InternetGatewayDevice.ManagementServer.PeriodicInformEnable', value: '1' },
        { name: 'InternetGatewayDevice.ManagementServer.PeriodicInformInterval', value: '3600' },
        // WiFi Configuration - OPEN
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID', value: ACS_CONFIG.wifi.ssid },
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.Enable', value: '1' },
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.BeaconType', value: 'Basic' },
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.BasicAuthenticationMode', value: 'None' },
        { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.BasicEncryptionModes', value: 'None' },
        // DHCP Disabled
        { name: 'InternetGatewayDevice.LANDevice.1.LANHostConfigManagement.DHCPServerEnable', value: '0' }
      ];
    }
    
    const response = xmlbuilder.create('soap-env:Envelope', { version: '1.0', encoding: 'UTF-8' })
      .att('xmlns:soap-env', 'http://schemas.xmlsoap.org/soap/envelope/')
      .att('xmlns:cwmp', 'urn:dslforum-org:cwmp-1-2')
      .ele('soap-env:Header')
        .ele('cwmp:ID', { 'soap-env:mustUnderstand': '1' }, 'SET_PARAM_VALUES')
      .up()
      .ele('soap-env:Body')
        .ele('cwmp:SetParameterValues')
          .ele('ParameterList', { 'soap-enc:arrayType': 'cwmp:ParameterValueStruct[' + params.length + ']' })
            .ele('ParameterValueStruct', params.map(p => ({
              Name: p.name,
              Value: { _: p.value, $: { 'xsi:type': 'xsd:string' } }
            })))
          .up()
          .ele('ParameterKey', 'acs_config')
        .up()
      .up()
      .end({ pretty: true });

    return response;
  }

  // Generate GetRPCMethods Response
  static generateGetRPCMethodsResponse() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<soap-env:Envelope xmlns:soap-env="http://schemas.xmlsoap.org/soap/envelope/" 
                   xmlns:cwmp="urn:dslforum-org:cwmp-1-2">
  <soap-env:Header>
    <cwmp:ID soap-env:mustUnderstand="1">GetRPCMethodsResponse</cwmp:ID>
  </soap-env:Header>
  <soap-env:Body>
    <cwmp:GetRPCMethodsResponse>
      <MethodList>
        <string>Inform</string>
        <string>GetRPCMethods</string>
        <string>TransferComplete</string>
        <string>Download</string>
        <string>SetParameterValues</string>
        <string>GetParameterValues</string>
        <string>Reboot</string>
        <string>FactoryReset</string>
      </MethodList>
    </cwmp:GetRPCMethodsResponse>
  </soap-env:Body>
</soap-env:Envelope>`;
  }

  // Generate SetParameterValues Response
  static generateSetParameterValuesResponse() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<soap-env:Envelope xmlns:soap-env="http://schemas.xmlsoap.org/soap/envelope/" 
                   xmlns:cwmp="urn:dslforum-org:cwmp-1-2">
  <soap-env:Header>
    <cwmp:ID soap-env:mustUnderstand="1">SetParameterValuesResponse</cwmp:ID>
  </soap-env:Header>
  <soap-env:Body>
    <cwmp:SetParameterValuesResponse>
      <Status>1</Status>
    </cwmp:SetParameterValuesResponse>
  </soap-env:Body>
</soap-env:Envelope>`;
  }
}

// ========== CONNECTION REQUEST HANDLER ==========
// Endpoint untuk menerima Connection Request dari ACS ke CPE
// Ini adalah endpoint yang akan dipanggil oleh ACS untuk mengirim perintah ke CPE
app.post('/connection-request', (req, res) => {
  console.log('📨 Received Connection Request from ACS');
  
  // Log semua headers
  console.log('Headers:', req.headers);
  console.log('Body:', req.body);
  
  // Terima Connection Request dan kirim response sederhana
  res.set('Content-Type', 'text/xml');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>
<soap-env:Envelope xmlns:soap-env="http://schemas.xmlsoap.org/soap/envelope/" 
                   xmlns:cwmp="urn:dslforum-org:cwmp-1-2">
  <soap-env:Body>
    <cwmp:InformResponse>
      <MaxEnvelopes>1</MaxEnvelopes>
    </cwmp:InformResponse>
  </soap-env:Body>
</soap-env:Envelope>`);
});

// ========== HANDLE INFORM MESSAGE ==========
async function handleInformMessage(informData, req, res) {
  try {
    const deviceInfo = {};
    
    // Extract device parameters
    if (informData.ParameterList?.ParameterValueStruct) {
      const params = Array.isArray(informData.ParameterList.ParameterValueStruct) 
        ? informData.ParameterList.ParameterValueStruct 
        : [informData.ParameterList.ParameterValueStruct];
      
      params.forEach(param => {
        if (param.Name && param.Value) {
          const name = param.Name._ || param.Name;
          const value = param.Value._ || param.Value;
          const key = name.split('.').pop();
          deviceInfo[key] = value;
        }
      });
    }

    // Create device object
    const device = new Device(deviceInfo);
    const clientIp = req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for'] || '127.0.0.1';
    device.ipAddress = clientIp;
    
    // Store device
    connectedDevices.set(device.serialNumber, {
      device,
      lastSeen: new Date(),
      ip: clientIp,
      type: device.getConfigType(),
      headers: req.headers
    });

    console.log(`\n📱 ========== DEVICE CONNECTED ==========`);
    console.log(`📦 Manufacturer: ${device.manufacturer}`);
    console.log(`🔢 Model: ${device.model}`);
    console.log(`🔑 Serial: ${device.serialNumber}`);
    console.log(`📍 IP: ${clientIp}`);
    console.log(`🔧 Type: ${device.getConfigType()}`);
    console.log(`📡 OUI: ${device.oui}`);
    console.log(`=======================================\n`);

    // Generate appropriate response
    res.set('Content-Type', 'text/xml; charset="utf-8"');
    const response = ConfigGenerator.generateInformResponse(deviceInfo);
    res.send(response);
    
    console.log(`✅ Sent InformResponse to ${device.serialNumber}`);
    
    // Schedule SetParameterValues untuk mengirim konfigurasi
    setTimeout(() => {
      sendConfigurationToDevice(device, clientIp);
    }, 2000);
    
  } catch (error) {
    console.error('❌ Handle Inform Error:', error);
    res.set('Content-Type', 'text/xml; charset="utf-8"');
    res.send(ConfigGenerator.generateInformResponse({}));
  }
}

// Fungsi untuk mengirim konfigurasi ke device
function sendConfigurationToDevice(device, acsIp) {
  console.log(`\n⚙️ Attempting to send configuration to ${device.serialNumber}`);
  console.log(`Device Type: ${device.getConfigType()}`);
  
  // Coba kirim SetParameterValues ke device
  // Dalam implementasi nyata, ACS akan mengirimkan perintah ini ke device
  // Tapi karena kita tidak bisa mengontrol koneksi dari ACS ke CPE,
  // kita hanya bisa menyiapkan response untuk device
  
  console.log(`📋 Configuration prepared for ${device.serialNumber}:`);
  console.log(`  - SSID: ${ACS_CONFIG.wifi.ssid}`);
  console.log(`  - Security: ${ACS_CONFIG.wifi.security}`);
  console.log(`  - DHCP Server: ${ACS_CONFIG.network.dhcpEnabled ? 'Enabled' : 'Disabled'}`);
  console.log(`  - ConnectionRequest URL: ${ACS_CONFIG.connectionRequest.url}`);
}

// ========== MAIN ACS ENDPOINT ==========
app.post('/acs', authenticate, async (req, res) => {
  try {
    const contentType = req.headers['content-type'] || '';
    
    if (contentType.includes('text/xml') || contentType.includes('application/xml')) {
      const xmlData = req.body;
      
      console.log(`📨 Received XML from device (${xmlData.length} bytes)`);
      
      parser.parseString(xmlData, async (err, result) => {
        if (err) {
          console.error('❌ XML Parse Error:', err);
          return res.status(400).send('Invalid XML');
        }

        // Extract SOAP Body
        const soapEnvelope = result['soap-env:Envelope'] || result['SOAP-ENV:Envelope'] || result;
        const soapBody = soapEnvelope['soap-env:Body'] || soapEnvelope['SOAP-ENV:Body'] || soapEnvelope;
        
        if (soapBody?.Inform) {
          // Handle Inform message from device
          console.log('📋 Received Inform message');
          await handleInformMessage(soapBody.Inform, req, res);
        } else if (soapBody?.GetRPCMethods) {
          // Handle GetRPCMethods
          console.log('📋 Received GetRPCMethods');
          res.set('Content-Type', 'text/xml; charset="utf-8"');
          res.send(ConfigGenerator.generateGetRPCMethodsResponse());
        } else if (soapBody?.SetParameterValuesResponse) {
          // Handle SetParameterValuesResponse dari device
          console.log('✅ Received SetParameterValuesResponse');
          res.set('Content-Type', 'text/xml; charset="utf-8"');
          res.send(`<?xml version="1.0"?>
<soap-env:Envelope xmlns:soap-env="http://schemas.xmlsoap.org/soap/envelope/">
  <soap-env:Body>
    <cwmp:TransferComplete/>
  </soap-env:Body>
</soap-env:Envelope>`);
        } else {
          // Unknown message
          const messageType = Object.keys(soapBody || {})[0];
          console.log('❓ Unknown message type:', messageType);
          res.set('Content-Type', 'text/xml; charset="utf-8"');
          res.send(ConfigGenerator.generateInformResponse({}));
        }
      });
    } else {
      console.log('❌ Unsupported content type:', contentType);
      res.status(400).send('Unsupported content type');
    }
  } catch (error) {
    console.error('❌ ACS Error:', error);
    res.status(500).send('Internal Server Error');
  }
});

// ========== ROUTES ==========

// Download configuration file
app.get('/acs/config/:vendor/:serial', authenticate, (req, res) => {
  const { vendor, serial } = req.params;
  const clientIp = req.ip || 'localhost';
  
  let config;
  let filename;
  let contentType;

  switch(vendor.toLowerCase()) {
    case 'huawei':
      config = ConfigGenerator.generateHuaweiConfig(serial, clientIp);
      filename = `huawei_config_${serial}.xml`;
      contentType = 'application/xml';
      console.log(`⬇️  Download Huawei config for ${serial}`);
      break;
    
    case 'zte':
      config = ConfigGenerator.generateZTEConfig(serial, clientIp);
      filename = `zte_config_${serial}.cfg`;
      contentType = 'text/xml';
      console.log(`⬇️  Download ZTE config for ${serial}`);
      break;
    
    default:
      console.log(`❌ Vendor tidak didukung: ${vendor}`);
      return res.status(400).send('Vendor tidak didukung');
  }

  res.set('Content-Type', contentType);
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(config);
});

// Test endpoint untuk melihat config yang dihasilkan
app.get('/acs/test/:vendor', (req, res) => {
  const { vendor } = req.params;
  const testSerial = 'TEST' + Date.now().toString().slice(-8);
  const clientIp = req.ip || 'localhost';
  
  let config;
  let title;

  switch(vendor.toLowerCase()) {
    case 'huawei':
      config = ConfigGenerator.generateHuaweiConfig(testSerial, clientIp);
      title = 'Huawei Configuration';
      break;
    
    case 'zte':
      config = ConfigGenerator.generateZTEConfig(testSerial, clientIp);
      title = 'ZTE Configuration';
      break;
    
    default:
      return res.status(400).send('Vendor tidak didukung');
  }

  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>ACS Test - ${title}</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 20px; }
        pre { background: #f5f5f5; padding: 15px; border-radius: 5px; overflow-x: auto; font-size: 12px; }
        .info-box { background: #e7f3ff; padding: 15px; border-left: 4px solid #007bff; margin: 10px 0; }
        .btn { display: inline-block; padding: 10px 15px; background: #007bff; color: white; text-decoration: none; border-radius: 5px; margin: 5px; }
        .btn:hover { background: #0056b3; }
        .btn-download { background: #28a745; }
        .btn-download:hover { background: #218838; }
        .credential { background: #fff3cd; padding: 10px; border-left: 4px solid #ffc107; margin: 10px 0; }
        table { border-collapse: collapse; width: 100%; margin: 10px 0; }
        th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
        th { background-color: #f2f2f2; }
        .warning { background: #fff3cd; color: #856404; padding: 10px; border-left: 4px solid #ffc107; }
      </style>
    </head>
    <body>
      <h1>${title}</h1>
      
      <div class="info-box">
        <h3>📋 Device Information</h3>
        <table>
          <tr><th>Serial Number</th><td>${testSerial}</td></tr>
          <tr><th>Vendor</th><td>${vendor}</td></tr>
          <tr><th>ACS Server URL</th><td>http://${clientIp}:${PORT}/acs</td></tr>
          <tr><th>SSID</th><td>${ACS_CONFIG.wifi.ssid}</td></tr>
          <tr><th>WiFi Security</th><td>${ACS_CONFIG.wifi.security} (OPEN NETWORK)</td></tr>
          <tr><th>DHCP Server</th><td>Disabled</td></tr>
        </table>
      </div>
      
      <div class="warning">
        <h3>⚠️ PERHATIAN: WiFi OPEN NETWORK</h3>
        <p>Konfigurasi ini membuat WiFi <strong>TANPA KEAMANAN</strong> (open network).</p>
        <p>Siapa saja dapat terhubung ke WiFi tanpa password.</p>
      </div>
      
      <div class="credential">
        <h3>🔐 ACS Authentication Credentials</h3>
        <table>
          <tr><th>ACS Username</th><td>${ACS_CONFIG.username}</td></tr>
          <tr><th>ACS Password</th><td>${ACS_CONFIG.password}</td></tr>
          <tr><th>ConnectionRequest URL</th><td>${ACS_CONFIG.connectionRequest.url}</td></tr>
          <tr><th>ConnectionRequest Username</th><td>${ACS_CONFIG.connectionRequest.username}</td></tr>
          <tr><th>ConnectionRequest Password</th><td>${ACS_CONFIG.connectionRequest.password}</td></tr>
        </table>
        <p><strong>Note:</strong> ConnectionRequest URL biasanya fixed di ONT/ONU dan tidak bisa diubah</p>
      </div>
      
      <div>
        <a class="btn btn-download" href="/acs/config/${vendor}/${testSerial}">📥 Download Config File</a>
        <a class="btn" href="/">🏠 Back to Home</a>
      </div>
      
      <h3>XML Configuration Preview:</h3>
      <pre>${config.substring(0, 3000)}${config.length > 3000 ? '... [TRUNCATED]' : ''}</pre>
    </body>
    </html>
  `);
});

// List connected devices
app.get('/acs/devices', (req, res) => {
  const devices = Array.from(connectedDevices.values()).map(d => ({
    serial: d.device.serialNumber,
    manufacturer: d.device.manufacturer,
    model: d.device.model,
    ip: d.ip,
    type: d.type,
    lastSeen: d.lastSeen.toLocaleString(),
    connectionRequestUrl: ACS_CONFIG.connectionRequest.url
  }));

  res.json({
    server: {
      name: ACS_CONFIG.serverName,
      port: PORT,
      acsUrl: `http://${req.hostname}:${PORT}/acs`,
      connectionRequestUrl: ACS_CONFIG.connectionRequest.url,
      credentials: {
        username: ACS_CONFIG.username,
        password: '********'
      },
      wifi: {
        ssid: ACS_CONFIG.wifi.ssid,
        security: ACS_CONFIG.wifi.security,
        dhcp: ACS_CONFIG.network.dhcpEnabled ? 'Enabled' : 'Disabled'
      },
      uptime: process.uptime().toFixed(2) + ' seconds'
    },
    count: devices.length,
    devices: devices
  });
});

// Test endpoint untuk connection request
app.get('/acs/test-connection-request', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head><title>Test Connection Request</title></head>
    <body>
      <h1>Test Connection Request</h1>
      <p>Endpoint untuk menerima Connection Request dari ACS: <code>${ACS_CONFIG.connectionRequest.url}</code></p>
      <p>Endpoint ini diimplementasikan di: <code>http://${req.hostname}:${PORT}/connection-request</code></p>
      <p><strong>Note:</strong> Dalam implementasi nyata, ACS akan mengirimkan request ke ONT/ONU di URL tersebut</p>
      <a href="/">Back to Home</a>
    </body>
    </html>
  `);
});

// ========== HOME PAGE ==========
app.get('/', (req, res) => {
  const serverUrl = `${req.protocol}://${req.get('host')}`;
  const localIp = getLocalIP();
  
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>${ACS_CONFIG.serverName}</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 20px; line-height: 1.6; background: #f5f5f5; }
        .container { max-width: 1200px; margin: 0 auto; background: white; padding: 30px; border-radius: 10px; box-shadow: 0 0 20px rgba(0,0,0,0.1); }
        header { background: linear-gradient(135deg, #007bff, #6610f2); color: white; padding: 30px; border-radius: 10px; margin-bottom: 30px; }
        .card { background: #f8f9fa; border: 1px solid #ddd; border-radius: 8px; padding: 25px; margin: 20px 0; }
        h1, h2, h3 { color: #333; }
        .btn { display: inline-block; padding: 12px 25px; color: white; border-radius: 6px; margin: 8px; text-decoration: none; font-weight: bold; }
        .btn-primary { background: #007bff; }
        .btn-primary:hover { background: #0056b3; }
        .btn-success { background: #28a745; }
        .btn-success:hover { background: #218838; }
        .btn-warning { background: #ffc107; color: #212529; }
        .btn-warning:hover { background: #e0a800; }
        .credential-box { background: #fff3cd; padding: 20px; border-radius: 8px; margin: 20px 0; }
        .warning-box { background: #f8d7da; color: #721c24; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 5px solid #dc3545; }
        .info-box { background: #d1ecf1; color: #0c5460; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 5px solid #17a2b8; }
        table { width: 100%; border-collapse: collapse; margin: 10px 0; }
        th, td { border: 1px solid #ddd; padding: 10px; text-align: left; }
        th { background: #f2f2f2; }
        .status { display: inline-block; padding: 5px 15px; border-radius: 20px; font-weight: bold; }
        .status-online { background: #d4edda; color: #155724; }
      </style>
    </head>
    <body>
      <div class="container">
        <header>
          <h1>${ACS_CONFIG.serverName}</h1>
          <p>Automatic Configuration Server for ONT/ONU Devices</p>
          <div class="status status-online">● ONLINE</div>
        </header>
        
        <div class="warning-box">
          <h3>⚠️ PERHATIAN: WIFI OPEN NETWORK</h3>
          <p>Server ini mengkonfigurasi WiFi dengan <strong>TANPA KEAMANAN (OPEN NETWORK)</strong>.</p>
          <p>SSID: <strong>${ACS_CONFIG.wifi.ssid}</strong> akan terbuka untuk umum tanpa password.</p>
        </div>
        
        <div class="info-box">
          <h3>📌 FITUR KONFIGURASI:</h3>
          <ul>
            <li>SSID WiFi: <strong>${ACS_CONFIG.wifi.ssid}</strong> (Open Network)</li>
            <li>DHCP Server: <strong>DISABLED</strong></li>
            <li>ConnectionRequest URL: <strong>${ACS_CONFIG.connectionRequest.url}</strong> (Fixed di ONT/ONU)</li>
            <li>Support: Huawei & ZTE ONT/ONU</li>
          </ul>
        </div>
        
        <div class="credential-box">
          <h3>🔐 CREDENTIALS UNTUK DIISI DI ONT/ONU:</h3>
          <table>
            <tr><th>Parameter</th><th>Value</th></tr>
            <tr><td><strong>ACS URL</strong></td><td><code>http://${localIp}:${PORT}/acs</code></td></tr>
            <tr><td><strong>Username</strong></td><td><code>${ACS_CONFIG.username}</code></td></tr>
            <tr><td><strong>Password</strong></td><td><code>${ACS_CONFIG.password}</code></td></tr>
          </table>
          <p><strong>Catatan:</strong> ConnectionRequest URL tidak bisa diubah di ONT/ONU, tetap gunakan default</p>
        </div>
        
        <div class="card">
          <h2>🚀 Quick Actions</h2>
          <div>
            <a class="btn btn-primary" href="/acs/test/huawei">Test Huawei Config</a>
            <a class="btn btn-primary" href="/acs/test/zte">Test ZTE Config</a>
            <a class="btn btn-success" href="/acs/devices">View Connected Devices</a>
            <a class="btn btn-warning" href="/acs/test-connection-request">Test Connection Request</a>
          </div>
        </div>
        
        <div class="card">
          <h2>📡 Server Information</h2>
          <table>
            <tr><td><strong>Server URL</strong></td><td><code>http://${localIp}:${PORT}</code></td></tr>
            <tr><td><strong>ACS Endpoint</strong></td><td><code>http://${localIp}:${PORT}/acs</code></td></tr>
            <tr><td><strong>Connection Request URL</strong></td><td><code>${ACS_CONFIG.connectionRequest.url}</code></td></tr>
            <tr><td><strong>Connected Devices</strong></td><td>${connectedDevices.size}</td></tr>
            <tr><td><strong>Server Uptime</strong></td><td>${process.uptime().toFixed(2)} seconds</td></tr>
          </table>
        </div>
        
        <div class="card">
          <h2>📝 Panduan Konfigurasi ONT/ONU</h2>
          
          <h3>Huawei:</h3>
          <ol>
            <li>Login ke ONT (biasanya 192.168.1.1)</li>
            <li>Pergi ke <strong>System Tools → TR-069 Client</strong></li>
            <li>Isi:
              <ul>
                <li><strong>ACS URL:</strong> http://${localIp}:${PORT}/acs</li>
                <li><strong>Username:</strong> ${ACS_CONFIG.username}</li>
                <li><strong>Password:</strong> ${ACS_CONFIG.password}</li>
                <li><strong>Connection Request:</strong> Biarkan default (tidak bisa diubah)</li>
              </ul>
            </li>
            <li>Save dan reboot</li>
          </ol>
          
          <h3>ZTE:</h3>
          <ol>
            <li>Login ke ONT (biasanya 192.168.1.1)</li>
            <li>Pergi ke <strong>Management → CWMP Settings</strong></li>
            <li>Isi:
              <ul>
                <li><strong>ACS URL:</strong> http://${localIp}:${PORT}/acs</li>
                <li><strong>Username:</strong> ${ACS_CONFIG.username}</li>
                <li><strong>Password:</strong> ${ACS_CONFIG.password}</li>
                <li><strong>Connection Request:</strong> Biarkan default</li>
              </ul>
            </li>
            <li>Save dan reboot</li>
          </ol>
        </div>
        
        <div class="card">
          <h2>🔗 API Endpoints</h2>
          <table>
            <tr><th>Endpoint</th><th>Description</th></tr>
            <tr><td><code>POST /acs</code></td><td>Main ACS endpoint (requires auth)</td></tr>
            <tr><td><code>GET /acs/config/:vendor/:serial</code></td><td>Download config file</td></tr>
            <tr><td><code>GET /acs/devices</code></td><td>List connected devices</td></tr>
            <tr><td><code>GET /acs/test/:vendor</code></td><td>Test config generator</td></tr>
            <tr><td><code>POST /connection-request</code></td><td>Connection Request endpoint</td></tr>
          </table>
        </div>
        
        <footer style="text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; color: #6c757d;">
          <p>${ACS_CONFIG.serverName} • ${ACS_CONFIG.adminEmail} • Port: ${PORT}</p>
          <p>WiFi: ${ACS_CONFIG.wifi.ssid} (Open Network) • DHCP: ${ACS_CONFIG.network.dhcpEnabled ? 'Enabled' : 'Disabled'}</p>
        </footer>
      </div>
    </body>
    </html>
  `);
});

// Helper function to get local IP
function getLocalIP() {
  const interfaces = require('os').networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

// Start server
const server = app.listen(PORT, () => {
  const localIp = getLocalIP();
  console.log(`
╔══════════════════════════════════════════════════════════════════════════════╗
║                         ACS SERVER BERJALAN                                  ║
╠══════════════════════════════════════════════════════════════════════════════╣
║  🔐 AUTHENTICATION REQUIRED                                                  ║
║  Username: ${ACS_CONFIG.username}                                           ║
║  Password: ${ACS_CONFIG.password}                                           ║
╠══════════════════════════════════════════════════════════════════════════════╣
║  🌐 SERVER URLS:                                                             ║
║  • Local:      http://localhost:${PORT}                                     ║
║  • Network:    http://${localIp}:${PORT}                                    ║
║  • ACS:        http://${localIp}:${PORT}/acs                                ║
╠══════════════════════════════════════════════════════════════════════════════╣
║  📡 FITUR KONFIGURASI:                                                       ║
║  • SSID: ${ACS_CONFIG.wifi.ssid}                                            ║
║  • SECURITY: ${ACS_CONFIG.wifi.security} (OPEN NETWORK)                     ║
║  • DHCP: DISABLED                                                           ║
║  • ConnectionRequest: ${ACS_CONFIG.connectionRequest.url}                   ║
╠══════════════════════════════════════════════════════════════════════════════╣
║  ⚠️  PERHATIAN:                                                              ║
║  • WiFi TANPA KEAMANAN (open network)                                       ║
║  • ConnectionRequest URL tidak bisa diubah di ONT/ONU                       ║
╚══════════════════════════════════════════════════════════════════════════════╝
  `);
  console.log('\n📡 Server siap menerima koneksi dari ONT/ONU...\n');
  console.log('⚠️  KONFIGURASI ONT/ONU:');
  console.log(`   URL: http://${localIp}:${PORT}/acs`);
  console.log(`   Username: ${ACS_CONFIG.username}`);
  console.log(`   Password: ${ACS_CONFIG.password}`);
  console.log(`   ConnectionRequest: ${ACS_CONFIG.connectionRequest.url} (fixed, jangan diubah)`);
  console.log('\n⚠️  PERINGATAN: WiFi akan dikonfigurasi sebagai OPEN NETWORK (tanpa password)!\n');
});

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n\n🛑 Server ACS dihentikan');
  console.log(`📊 Total device terhubung: ${connectedDevices.size}`);
  process.exit(0);
});
