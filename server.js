const express = require('express');
const xml2js = require('xml2js');
const crypto = require('crypto');
const basicAuth = require('express-basic-auth');
const session = require('express-session');
const app = express();

// Konfigurasi ACS
const ACS_CONFIG = {
    username: 'admin',
    password: 'acs_password_123',
    port: 7547,
    dashboardPort: 3000
};

// Database in-memory
const connectedModems = new Map();
const modemHistory = [];

// Middleware
app.use(express.text({ type: 'text/xml' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
    secret: 'acs_dashboard_secret_2024',
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false }
}));

// Middleware autentikasi
app.use('/acs', basicAuth({
    users: { [ACS_CONFIG.username]: ACS_CONFIG.password },
    challenge: true,
    realm: 'ACS Server'
}));

const dashboardAuth = basicAuth({
    users: { [ACS_CONFIG.username]: ACS_CONFIG.password },
    challenge: true,
    realm: 'Dashboard Admin'
});

// Parser XML
const xmlParser = new xml2js.Parser({ explicitArray: false, ignoreAttrs: false });
const xmlBuilder = new xml2js.Builder({ xmldec: { version: '1.0', encoding: 'UTF-8' } });

// Helper functions (sama seperti sebelumnya)
function saveModemData(deviceInfo, clientIP) {
    const deviceId = deviceInfo.SerialNumber?._ || 'unknown';
    const oui = deviceInfo.OUI?._ || '';
    const productClass = deviceInfo.ProductClass?._ || '';
    const manufacturer = deviceInfo.Manufacturer?._ || '';
    
    const modemData = {
        id: deviceId,
        serialNumber: deviceId,
        oui: oui,
        productClass: productClass,
        manufacturer: manufacturer,
        ipAddress: clientIP,
        lastSeen: new Date(),
        firstSeen: connectedModems.has(deviceId) ? connectedModems.get(deviceId).firstSeen : new Date(),
        connectionCount: connectedModems.has(deviceId) ? connectedModems.get(deviceId).connectionCount + 1 : 1,
        vendor: getVendorFromOUI(oui),
        status: 'connected',
        configStatus: 'pending'
    };
    
    connectedModems.set(deviceId, modemData);
    
    modemHistory.push({
        ...modemData,
        timestamp: new Date(),
        action: 'inform'
    });
    
    if (modemHistory.length > 1000) {
        modemHistory.splice(0, modemHistory.length - 1000);
    }
    
    return modemData;
}

function getVendorFromOUI(oui) {
    const vendorMap = {
        '0019C6': 'ZTE',
        '00E0FC': 'Huawei',
        '0016E4': 'Huawei',
        'F8DFA8': 'ZTE',
        '8C34FD': 'Huawei',
        '4C1FCC': 'Huawei',
        'B0F1A3': 'ZTE'
    };
    
    return vendorMap[oui] || 'Unknown';
}

function generateCWMPResponse() {
    return {
        'soap:Envelope': {
            '$': {
                'xmlns:soap': 'http://schemas.xmlsoap.org/soap/envelope/',
                'xmlns:xsd': 'http://www.w3.org/2001/XMLSchema',
                'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
                'xmlns:cwmp': 'urn:dslforum-org:cwmp-1-2'
            },
            'soap:Header': {},
            'soap:Body': {
                'cwmp:InformResponse': {
                    'MaxEnvelopes': '1'
                }
            }
        }
    };
}

function createZTEConfig(deviceId) {
    if (connectedModems.has(deviceId)) {
        const modem = connectedModems.get(deviceId);
        modem.configStatus = 'configuring';
        modem.lastConfigAttempt = new Date();
        connectedModems.set(deviceId, modem);
    }
    
    return {
        'soap:Envelope': {
            '$': {
                'xmlns:soap': 'http://schemas.xmlsoap.org/soap/envelope/',
                'xmlns:xsd': 'http://www.w3.org/2001/XMLSchema',
                'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
                'xmlns:cwmp': 'urn:dslforum-org:cwmp-1-2'
            },
            'soap:Header': {},
            'soap:Body': {
                'cwmp:SetParameterValues': {
                    'ParameterList': {
                        'SOAP-ENC:Array': {
                            '$': { 'SOAP-ENC:arrayType': 'cwmp:ParameterValueStruct[3]' },
                            'item': [
                                {
                                    'Name': 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID',
                                    'Value': { '_': 'Emmeril@Hotspot', '$': { 'type': 'xsd:string' } }
                                },
                                {
                                    'Name': 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.BeaconType',
                                    'Value': { '_': 'None', '$': { 'type': 'xsd:string' } }
                                },
                                {
                                    'Name': 'InternetGatewayDevice.LANDevice.1.DHCPConfig.Enable',
                                    'Value': { '_': '0', '$': { 'type': 'xsd:boolean' } }
                                }
                            ]
                        }
                    },
                    'ParameterKey': 'config_zte_' + Date.now()
                }
            }
        }
    };
}

function createHuaweiConfig(deviceId) {
    if (connectedModems.has(deviceId)) {
        const modem = connectedModems.get(deviceId);
        modem.configStatus = 'configuring';
        modem.lastConfigAttempt = new Date();
        connectedModems.set(deviceId, modem);
    }
    
    return {
        'soap:Envelope': {
            '$': {
                'xmlns:soap': 'http://schemas.xmlsoap.org/soap/envelope/',
                'xmlns:xsd': 'http://www.w3.org/2001/XMLSchema',
                'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
                'xmlns:cwmp': 'urn:dslforum-org:cwmp-1-2'
            },
            'soap:Header': {},
            'soap:Body': {
                'cwmp:SetParameterValues': {
                    'ParameterList': {
                        'SOAP-ENC:Array': {
                            '$': { 'SOAP-ENC:arrayType': 'cwmp:ParameterValueStruct[4]' },
                            'item': [
                                {
                                    'Name': 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID',
                                    'Value': { '_': 'Emmeril@Hotspot', '$': { 'type': 'xsd:string' } }
                                },
                                {
                                    'Name': 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.BeaconType',
                                    'Value': { '_': 'None', '$': { 'type': 'xsd:string' } }
                                },
                                {
                                    'Name': 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.WPAEncryptionModes',
                                    'Value': { '_': 'None', '$': { 'type': 'xsd:string' } }
                                },
                                {
                                    'Name': 'InternetGatewayDevice.LANDevice.1.DHCPConfig.Enable',
                                    'Value': { '_': 'false', '$': { 'type': 'xsd:boolean' } }
                                }
                            ]
                        }
                    },
                    'ParameterKey': 'config_huawei_' + Date.now()
                }
            }
        }
    };
}

// Endpoint ACS (TR-069)
app.post('/acs', async (req, res) => {
    try {
        const clientIP = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
        const xml = await xmlParser.parseStringPromise(req.body);
        const cwmpMessage = xml['soap:Envelope']?.['soap:Body'];
        
        if (!cwmpMessage) {
            throw new Error('Invalid CWMP message');
        }

        let response;
        
        if (cwmpMessage.Inform) {
            const deviceId = cwmpMessage.Inform?.DeviceId?.SerialNumber?._ || 'unknown';
            const deviceInfo = cwmpMessage.Inform?.DeviceId || {};
            
            console.log(`Device connected: ${deviceId} from ${clientIP}`);
            
            const modemData = saveModemData(deviceInfo, clientIP);
            
            response = generateCWMPResponse();
            
            const oui = deviceInfo.OUI?._ || '';
            const productClass = deviceInfo.ProductClass?._ || '';
            
            if (oui.includes('0019C6') || productClass.toLowerCase().includes('zte')) {
                console.log(`Sending ZTE configuration to ${deviceId}...`);
                modemData.vendor = 'ZTE';
                response = createZTEConfig(deviceId);
            } else if (oui.includes('00E0FC') || productClass.toLowerCase().includes('huawei')) {
                console.log(`Sending Huawei configuration to ${deviceId}...`);
                modemData.vendor = 'Huawei';
                response = createHuaweiConfig(deviceId);
            }
            
            connectedModems.set(deviceId, modemData);
        }
        else if (cwmpMessage.GetParameterValuesResponse) {
            console.log('Received GetParameterValuesResponse');
            response = generateCWMPResponse();
        }
        else if (cwmpMessage.SetParameterValuesResponse) {
            const status = cwmpMessage.SetParameterValuesResponse?.Status?._ === '0' ? 'Success' : 'Failed';
            console.log(`Configuration applied: ${status}`);
            response = generateCWMPResponse();
        }
        else {
            response = generateCWMPResponse();
        }

        res.set('Content-Type', 'text/xml');
        res.send(xmlBuilder.buildObject(response));
        
    } catch (error) {
        console.error('Error processing request:', error);
        res.status(500).send('Internal Server Error');
    }
});

// API endpoints (sama seperti sebelumnya)
app.get('/api/modems', dashboardAuth, (req, res) => {
    const modemsArray = Array.from(connectedModems.values());
    
    const stats = {
        total: modemsArray.length,
        connected: modemsArray.filter(m => m.status === 'connected').length,
        zte: modemsArray.filter(m => m.vendor === 'ZTE').length,
        huawei: modemsArray.filter(m => m.vendor === 'Huawei').length,
        unknownVendor: modemsArray.filter(m => m.vendor === 'Unknown').length
    };
    
    res.json({
        success: true,
        stats: stats,
        modems: modemsArray,
        timestamp: new Date()
    });
});

app.get('/api/history', dashboardAuth, (req, res) => {
    const limit = parseInt(req.query.limit) || 50;
    const recentHistory = modemHistory.slice(-limit).reverse();
    
    res.json({
        success: true,
        history: recentHistory,
        total: modemHistory.length
    });
});

app.delete('/api/modems/:id', dashboardAuth, (req, res) => {
    const deviceId = req.params.id;
    
    if (connectedModems.has(deviceId)) {
        connectedModems.delete(deviceId);
        res.json({
            success: true,
            message: `Modem ${deviceId} removed`
        });
    } else {
        res.status(404).json({
            success: false,
            message: 'Modem not found'
        });
    }
});

// Dashboard admin dengan tampilan mobile-friendly
app.get('/dashboard', dashboardAuth, (req, res) => {
    const modemsArray = Array.from(connectedModems.values());
    const stats = {
        total: modemsArray.length,
        connected: modemsArray.filter(m => m.status === 'connected').length,
        zte: modemsArray.filter(m => m.vendor === 'ZTE').length,
        huawei: modemsArray.filter(m => m.vendor === 'Huawei').length,
        unknown: modemsArray.filter(m => m.vendor === 'Unknown').length
    };
    
    // HTML Dashboard yang sudah dioptimalkan untuk mobile
    const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0">
        <title>ACS Dashboard</title>
        <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.1.3/dist/css/bootstrap.min.css" rel="stylesheet">
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.8.1/font/bootstrap-icons.css">
        <style>
            :root {
                --primary-color: #4361ee;
                --secondary-color: #3a0ca3;
                --success-color: #4cc9f0;
                --warning-color: #f72585;
                --dark-color: #212529;
                --light-color: #f8f9fa;
                --card-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
                --card-radius: 12px;
            }
            
            body { 
                background-color: #f8fafc;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                padding-bottom: 20px;
            }
            
            .navbar-brand {
                font-weight: 600;
                font-size: 1.1rem;
            }
            
            /* Stats Cards - Mobile Optimized */
            .stats-container {
                padding: 0 5px;
            }
            
            .stat-card {
                border-radius: var(--card-radius);
                border: none;
                box-shadow: var(--card-shadow);
                margin-bottom: 12px;
                transition: all 0.3s ease;
                overflow: hidden;
                min-height: 120px;
                display: flex;
                flex-direction: column;
                justify-content: center;
            }
            
            .stat-card:hover {
                transform: translateY(-3px);
                box-shadow: 0 6px 12px rgba(0, 0, 0, 0.15);
            }
            
            .stat-card .card-body {
                padding: 20px 15px;
                position: relative;
            }
            
            .stat-icon {
                position: absolute;
                right: 15px;
                top: 50%;
                transform: translateY(-50%);
                opacity: 0.8;
                font-size: 2.2rem;
            }
            
            .stat-number {
                font-size: 1.8rem;
                font-weight: 700;
                margin-bottom: 5px;
                line-height: 1.2;
            }
            
            .stat-label {
                font-size: 0.85rem;
                color: rgba(255, 255, 255, 0.9);
                font-weight: 500;
                letter-spacing: 0.3px;
            }
            
            /* Color variants */
            .stat-total {
                background: linear-gradient(135deg, var(--primary-color), var(--secondary-color));
                color: white;
            }
            
            .stat-connected {
                background: linear-gradient(135deg, #10b981, #059669);
                color: white;
            }
            
            .stat-zte {
                background: linear-gradient(135deg, #0ea5e9, #0284c7);
                color: white;
            }
            
            .stat-huawei {
                background: linear-gradient(135deg, #f59e0b, #d97706);
                color: white;
            }
            
            .stat-unknown {
                background: linear-gradient(135deg, #6b7280, #4b5563);
                color: white;
            }
            
            /* Main content card */
            .main-card {
                border-radius: var(--card-radius);
                border: none;
                box-shadow: var(--card-shadow);
                margin-top: 10px;
            }
            
            .card-header {
                background-color: white;
                border-bottom: 1px solid #e5e7eb;
                padding: 18px 20px;
                border-radius: var(--card-radius) var(--card-radius) 0 0 !important;
            }
            
            .card-header h5 {
                font-weight: 600;
                color: var(--dark-color);
                font-size: 1.1rem;
                margin: 0;
            }
            
            /* Table responsive */
            .table-responsive {
                border-radius: 0 0 var(--card-radius) var(--card-radius);
                max-height: 500px;
                overflow-y: auto;
            }
            
            .table {
                margin-bottom: 0;
                font-size: 0.9rem;
            }
            
            .table thead th {
                background-color: #f9fafb;
                border-bottom-width: 2px;
                font-weight: 600;
                color: #374151;
                padding: 12px 15px;
                position: sticky;
                top: 0;
                z-index: 10;
            }
            
            .table tbody td {
                padding: 12px 15px;
                vertical-align: middle;
                border-color: #f3f4f6;
            }
            
            .table tbody tr:hover {
                background-color: #f9fafb;
            }
            
            /* Badges */
            .badge-vendor {
                font-size: 0.75rem;
                padding: 4px 10px;
                font-weight: 500;
                border-radius: 20px;
            }
            
            .badge-zte {
                background-color: rgba(14, 165, 233, 0.1);
                color: #0284c7;
                border: 1px solid rgba(14, 165, 233, 0.2);
            }
            
            .badge-huawei {
                background-color: rgba(245, 158, 11, 0.1);
                color: #d97706;
                border: 1px solid rgba(245, 158, 11, 0.2);
            }
            
            .badge-unknown {
                background-color: rgba(107, 114, 128, 0.1);
                color: #6b7280;
                border: 1px solid rgba(107, 114, 128, 0.2);
            }
            
            /* Status indicators */
            .status-connected {
                color: #10b981;
                font-weight: 500;
                font-size: 0.85rem;
            }
            
            .status-connected i {
                font-size: 0.7rem;
                margin-right: 5px;
            }
            
            /* Buttons */
            .btn-sm {
                padding: 4px 10px;
                font-size: 0.85rem;
                border-radius: 6px;
            }
            
            .btn-refresh {
                background-color: var(--primary-color);
                border-color: var(--primary-color);
                color: white;
                font-weight: 500;
                padding: 8px 16px;
                font-size: 0.9rem;
            }
            
            .btn-refresh:hover {
                background-color: var(--secondary-color);
                border-color: var(--secondary-color);
                color: white;
            }
            
            /* Config card */
            .config-card {
                background: linear-gradient(135deg, #f8fafc, #f1f5f9);
                border: 1px solid #e2e8f0;
            }
            
            /* Empty state */
            .empty-state {
                padding: 40px 20px;
                text-align: center;
                color: #9ca3af;
            }
            
            .empty-state i {
                font-size: 3rem;
                margin-bottom: 15px;
                opacity: 0.5;
            }
            
            /* Responsive adjustments */
            @media (max-width: 576px) {
                .container {
                    padding-left: 10px;
                    padding-right: 10px;
                }
                
                .stat-card {
                    min-height: 110px;
                }
                
                .stat-number {
                    font-size: 1.6rem;
                }
                
                .stat-icon {
                    font-size: 1.8rem;
                }
                
                .table th, .table td {
                    padding: 10px 8px;
                    font-size: 0.85rem;
                }
                
                .btn-refresh {
                    padding: 6px 12px;
                    font-size: 0.85rem;
                }
            }
            
            @media (min-width: 768px) {
                .stats-container {
                    padding: 0 10px;
                }
                
                .stat-card {
                    min-height: 130px;
                }
                
                .stat-number {
                    font-size: 2rem;
                }
                
                .stat-icon {
                    font-size: 2.5rem;
                }
            }
            
            /* Scrollbar styling */
            .table-responsive::-webkit-scrollbar {
                width: 6px;
                height: 6px;
            }
            
            .table-responsive::-webkit-scrollbar-track {
                background: #f1f1f1;
                border-radius: 10px;
            }
            
            .table-responsive::-webkit-scrollbar-thumb {
                background: #c1c1c1;
                border-radius: 10px;
            }
            
            .table-responsive::-webkit-scrollbar-thumb:hover {
                background: #a1a1a1;
            }
        </style>
    </head>
    <body>
        <nav class="navbar navbar-dark bg-dark shadow-sm">
            <div class="container-fluid">
                <span class="navbar-brand mb-0">
                    <i class="bi bi-router me-2"></i>ACS Dashboard
                </span>
                <span class="text-light d-none d-md-block">
                    <small><i class="bi bi-clock me-1"></i>${new Date().toLocaleString()}</small>
                </span>
            </div>
        </nav>
        
        <div class="container mt-3">
            <!-- Header dengan stats -->
            <div class="d-flex justify-content-between align-items-center mb-3">
                <h5 class="mb-0 d-none d-md-block">Dashboard Overview</h5>
                <div class="d-flex align-items-center">
                    <small class="text-muted me-3 d-none d-md-block">Auto-refresh: 30s</small>
                    <button class="btn btn-refresh btn-sm" onclick="refreshData()">
                        <i class="bi bi-arrow-clockwise me-1"></i>Refresh
                    </button>
                </div>
            </div>
            
            <!-- Stats Cards Grid - Mobile Optimized -->
            <div class="row g-2 g-md-3 stats-container">
                <div class="col-6 col-sm-4 col-lg">
                    <div class="card stat-card stat-total">
                        <div class="card-body">
                            <div class="stat-number">${stats.total}</div>
                            <div class="stat-label">TOTAL MODEMS</div>
                            <i class="bi bi-router-fill stat-icon"></i>
                        </div>
                    </div>
                </div>
                <div class="col-6 col-sm-4 col-lg">
                    <div class="card stat-card stat-connected">
                        <div class="card-body">
                            <div class="stat-number">${stats.connected}</div>
                            <div class="stat-label">CONNECTED</div>
                            <i class="bi bi-wifi stat-icon"></i>
                        </div>
                    </div>
                </div>
                <div class="col-6 col-sm-4 col-lg">
                    <div class="card stat-card stat-zte">
                        <div class="card-body">
                            <div class="stat-number">${stats.zte}</div>
                            <div class="stat-label">ZTE MODEMS</div>
                            <i class="bi bi-device-ssd stat-icon"></i>
                        </div>
                    </div>
                </div>
                <div class="col-6 col-sm-4 col-lg">
                    <div class="card stat-card stat-huawei">
                        <div class="card-body">
                            <div class="stat-number">${stats.huawei}</div>
                            <div class="stat-label">HUAWEI MODEMS</div>
                            <i class="bi bi-hdd-network stat-icon"></i>
                        </div>
                    </div>
                </div>
                <div class="col-6 col-sm-4 col-lg">
                    <div class="card stat-card stat-unknown">
                        <div class="card-body">
                            <div class="stat-number">${stats.unknown}</div>
                            <div class="stat-label">UNKNOWN</div>
                            <i class="bi bi-question-circle stat-icon"></i>
                        </div>
                    </div>
                </div>
            </div>
            
            <!-- Modems Table -->
            <div class="card main-card mt-3">
                <div class="card-header d-flex justify-content-between align-items-center">
                    <h5 class="mb-0">
                        <i class="bi bi-list-ul me-2"></i>Connected Modems
                        <span class="badge bg-secondary ms-2">${modemsArray.length}</span>
                    </h5>
                    <div class="d-flex align-items-center">
                        <span class="text-muted me-2 d-none d-sm-block">Last update: ${new Date().toLocaleTimeString()}</span>
                    </div>
                </div>
                <div class="table-responsive">
                    <table class="table table-hover mb-0">
                        <thead>
                            <tr>
                                <th width="50">#</th>
                                <th>Serial Number</th>
                                <th>Vendor</th>
                                <th class="d-none d-md-table-cell">IP Address</th>
                                <th>Last Seen</th>
                                <th class="d-none d-sm-table-cell">Connections</th>
                                <th>Status</th>
                                <th width="100">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${modemsArray.length > 0 ? modemsArray.map((modem, index) => `
                            <tr>
                                <td class="fw-bold">${index + 1}</td>
                                <td>
                                    <div class="d-flex flex-column">
                                        <code class="text-primary" style="font-size: 0.85rem;">${modem.serialNumber.substring(0, 12)}${modem.serialNumber.length > 12 ? '...' : ''}</code>
                                        <small class="text-muted d-md-none">${modem.ipAddress}</small>
                                    </div>
                                </td>
                                <td>
                                    <span class="badge badge-vendor ${modem.vendor === 'ZTE' ? 'badge-zte' : modem.vendor === 'Huawei' ? 'badge-huawei' : 'badge-unknown'}">
                                        ${modem.vendor}
                                    </span>
                                </td>
                                <td class="d-none d-md-table-cell">
                                    <span class="text-muted">${modem.ipAddress}</span>
                                </td>
                                <td>
                                    <small>${new Date(modem.lastSeen).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</small>
                                    <br>
                                    <small class="text-muted">${new Date(modem.lastSeen).toLocaleDateString()}</small>
                                </td>
                                <td class="d-none d-sm-table-cell">
                                    <span class="badge bg-light text-dark border">${modem.connectionCount}</span>
                                </td>
                                <td>
                                    <span class="status-connected">
                                        <i class="bi bi-circle-fill"></i>Online
                                    </span>
                                </td>
                                <td>
                                    <div class="btn-group btn-group-sm" role="group">
                                        <button type="button" class="btn btn-outline-info" onclick="viewDetails('${modem.serialNumber}')" title="View Details">
                                            <i class="bi bi-eye"></i>
                                        </button>
                                        <button type="button" class="btn btn-outline-danger" onclick="removeModem('${modem.serialNumber}')" title="Remove">
                                            <i class="bi bi-trash"></i>
                                        </button>
                                    </div>
                                </td>
                            </tr>
                            `).join('') : `
                            <tr>
                                <td colspan="8">
                                    <div class="empty-state">
                                        <i class="bi bi-inbox"></i>
                                        <h6 class="mt-2 mb-1">No Modems Connected</h6>
                                        <p class="mb-0" style="font-size: 0.9rem;">Waiting for modem connections...</p>
                                    </div>
                                </td>
                            </tr>
                            `}
                        </tbody>
                    </table>
                </div>
            </div>
            
            <!-- Configuration Info -->
            <div class="row mt-3">
                <div class="col-md-6 mb-3">
                    <div class="card config-card h-100">
                        <div class="card-body">
                            <h6 class="card-title mb-3">
                                <i class="bi bi-gear me-2"></i>ACS Configuration
                            </h6>
                            <ul class="list-unstyled mb-0">
                                <li class="mb-2">
                                    <small><strong>ACS URL:</strong></small><br>
                                    <code style="font-size: 0.8rem;">http://${ACS_CONFIG.username}:${ACS_CONFIG.password}@[SERVER]:${ACS_CONFIG.port}/acs</code>
                                </li>
                                <li class="mb-2">
                                    <small><strong>Dashboard:</strong></small><br>
                                    <code style="font-size: 0.8rem;">http://[SERVER]:${ACS_CONFIG.dashboardPort}/dashboard</code>
                                </li>
                                <li>
                                    <small><strong>Username:</strong> ${ACS_CONFIG.username}</small><br>
                                    <small><strong>Password:</strong> ${ACS_CONFIG.password}</small>
                                </li>
                            </ul>
                        </div>
                    </div>
                </div>
                <div class="col-md-6 mb-3">
                    <div class="card config-card h-100">
                        <div class="card-body">
                            <h6 class="card-title mb-3">
                                <i class="bi bi-broadcast me-2"></i>Applied Settings
                            </h6>
                            <div class="row">
                                <div class="col-6 mb-2">
                                    <div class="d-flex align-items-center">
                                        <i class="bi bi-wifi text-primary me-2"></i>
                                        <div>
                                            <small class="d-block text-muted">SSID</small>
                                            <strong class="d-block">Emmeril@Hotspot</strong>
                                        </div>
                                    </div>
                                </div>
                                <div class="col-6 mb-2">
                                    <div class="d-flex align-items-center">
                                        <i class="bi bi-shield text-warning me-2"></i>
                                        <div>
                                            <small class="d-block text-muted">Security</small>
                                            <strong class="d-block">Open</strong>
                                        </div>
                                    </div>
                                </div>
                                <div class="col-6">
                                    <div class="d-flex align-items-center">
                                        <i class="bi bi-hdd-stack text-success me-2"></i>
                                        <div>
                                            <small class="d-block text-muted">DHCP</small>
                                            <strong class="d-block">Disabled</strong>
                                        </div>
                                    </div>
                                </div>
                                <div class="col-6">
                                    <div class="d-flex align-items-center">
                                        <i class="bi bi-pc-display text-info me-2"></i>
                                        <div>
                                            <small class="d-block text-muted">Vendors</small>
                                            <strong class="d-block">ZTE & Huawei</strong>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            
            <!-- Footer -->
            <div class="text-center mt-4 mb-3">
                <small class="text-muted">
                    ACS Server v1.0 • ${new Date().getFullYear()} • Auto-refresh in <span id="countdown">30</span>s
                </small>
            </div>
        </div>

        <script>
            // Refresh functions
            function refreshData() {
                location.reload();
            }
            
            function viewDetails(serial) {
                alert('Viewing details for: ' + serial + '\\n\\nFull functionality would show detailed modem information.');
            }
            
            function removeModem(serial) {
                if (confirm('Are you sure you want to remove modem:\\n' + serial + '?')) {
                    fetch('/api/modems/' + encodeURIComponent(serial), {
                        method: 'DELETE',
                        headers: {
                            'Authorization': 'Basic ' + btoa('${ACS_CONFIG.username}:${ACS_CONFIG.password}')
                        }
                    })
                    .then(response => response.json())
                    .then(data => {
                        if (data.success) {
                            showToast('Modem removed successfully', 'success');
                            setTimeout(refreshData, 1000);
                        } else {
                            showToast('Error: ' + data.message, 'danger');
                        }
                    })
                    .catch(error => {
                        console.error('Error:', error);
                        showToast('Error removing modem', 'danger');
                    });
                }
            }
            
            function showToast(message, type) {
                // Simple toast notification
                const toast = document.createElement('div');
                toast.className = \`position-fixed bottom-0 end-0 m-3 p-3 bg-\${type === 'success' ? 'success' : 'danger'} text-white rounded shadow\`;
                toast.style.zIndex = '9999';
                toast.innerHTML = \`
                    <div class="d-flex align-items-center">
                        <i class="bi \${type === 'success' ? 'bi-check-circle' : 'bi-exclamation-circle'} me-2\"></i>
                        <span>\${message}</span>
                    </div>
                \`;
                document.body.appendChild(toast);
                setTimeout(() => toast.remove(), 3000);
            }
            
            // Auto-refresh countdown
            let countdown = 30;
            const countdownElement = document.getElementById('countdown');
            
            const countdownInterval = setInterval(() => {
                countdown--;
                if (countdownElement) {
                    countdownElement.textContent = countdown;
                }
                if (countdown <= 0) {
                    clearInterval(countdownInterval);
                    refreshData();
                }
            }, 1000);
            
            // Auto-refresh every 30 seconds
            setTimeout(refreshData, 30000);
            
            // Handle back button and prevent form submission
            document.addEventListener('keydown', function(e) {
                if (e.key === 'F5' || (e.ctrlKey && e.key === 'r')) {
                    e.preventDefault();
                    refreshData();
                }
            });
        </script>
    </body>
    </html>
    `;
    
    res.send(html);
});

app.get('/', (req, res) => {
    res.redirect('/dashboard');
});

app.get('/status', (req, res) => {
    const modemsArray = Array.from(connectedModems.values());
    
    res.json({
        status: 'ACS Server Running',
        ports: {
            acs: ACS_CONFIG.port,
            dashboard: ACS_CONFIG.dashboardPort
        },
        connected_modems: modemsArray.length,
        username: ACS_CONFIG.username,
        config: {
            ssid: 'Emmeril@Hotspot',
            security: 'open (no password)',
            dhcp: 'disabled'
        }
    });
});

// Jalankan server
const acsServer = app.listen(ACS_CONFIG.port, () => {
    console.log(`ACS Server running on port ${ACS_CONFIG.port}`);
    console.log(`ACS Endpoint: http://${ACS_CONFIG.username}:${ACS_CONFIG.password}@localhost:${ACS_CONFIG.port}/acs`);
});

const dashboardServer = app.listen(ACS_CONFIG.dashboardPort, () => {
    console.log(`\nDashboard running on port ${ACS_CONFIG.dashboardPort}`);
    console.log(`Dashboard URL: http://localhost:${ACS_CONFIG.dashboardPort}/dashboard`);
    console.log(`Username: ${ACS_CONFIG.username}`);
    console.log(`Password: ${ACS_CONFIG.password}`);
    console.log('\nAccess points:');
    console.log(`- Dashboard: http://localhost:${ACS_CONFIG.dashboardPort}/dashboard`);
    console.log(`- API Modems: http://localhost:${ACS_CONFIG.dashboardPort}/api/modems`);
    console.log(`- Status: http://localhost:${ACS_CONFIG.dashboardPort}/status`);
});

// Cleanup modems yang lama
setInterval(() => {
    const now = new Date();
    const thirtyMinutesAgo = new Date(now.getTime() - 30 * 60000);
    
    for (const [deviceId, modem] of connectedModems.entries()) {
        if (modem.lastSeen < thirtyMinutesAgo) {
            console.log(`Removing stale modem: ${deviceId}`);
            modemHistory.push({
                ...modem,
                timestamp: new Date(),
                action: 'timeout'
            });
            connectedModems.delete(deviceId);
        }
    }
}, 60000);

module.exports = { app, connectedModems };