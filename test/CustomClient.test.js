import { expect, jest, test } from '@jest/globals';
import { CustomClient } from '../CustomClient.js';

describe('Custom Client', () => {
  const connectURL = "https://hastings.net/"
  const jsonURL = connectURL + "catalog.json?q="
  const catalogURL = connectURL + "catalog?q="
  const result_count = 2000
  const capped_results = 1000
  const title = "The Library Catalog Interfaces 'They' Don't Want You to Know About"
  const subject = "REST APIs -- Conspiracy Theories"
  const inputQuery = `subject = "${subject}"`
  const outputQuery = encodeURIComponent(`mainSubject="${subject}"`)
  const linkQuery = `link = "${jsonURL + outputQuery}"`
  const config = { 
    "connectUrl": connectURL,
    "resultCountBaseUrl": jsonURL,
    "recordsBaseUrl": "https://hastings.net/catalog.json?q=",   
    "relators": {'default':'='},
    "indexes": [{"code":"subject","paramName":"mainSubject"}],
    "recIdField": "id",
    "pageParam": "page",
    "maxRecsParam": "results_per_page",    
  }
  const configJSON = { ...config, 
    "resultFormat": "json", 
    "recordsField": "$.records",
    "catalogLinkUrl": catalogURL,
    "resultCountField": "json:$.result_count",
    "throttle": 1000,
    "resultsCap": capped_results,
    "transforms": {
      "catalogToAPI": [        
        {"match":"Conspiracy", "flags":"", "replace":"REDACTED"}
      ]
    }
  }
  const configXML = { ...config, 
    "wrappers":["json:$.xmlRecord"], 
    "recordsField": "$.records",
    "resultFormat": "xml",    
    "catalogLinkUrl": catalogURL,
    "resultCountField": "json:$.result_count"
  }
  const configXMLNS = { ...config,
    "resultFormat": "xml", 
    "namespaces": {
      "marc": "http://www.loc.gov/MARC21/slim"
    } 
  }
  const mockDataJSON = { 
    result_count: result_count,
    records: {title: title}
  }
  const xml = `<title>${title}</title><subject>${subject}</subject>`
  const xmlRecord = `<record>${xml}</record>`
  const xmlRecordNS = `<record xmlns="http://www.loc.gov/MARC21/slim">${xml}</record>`
  const mockDataXML = { 
    result_count: result_count,
    records: [{xmlRecord: xmlRecord}]
  }
  const mockDataEmpty = {
    result_count: 0,
    records: ""
  }
  var fetchSpy
  var timeoutSpy

  beforeEach(() => {
    jest.useFakeTimers();
    fetchSpy = jest.spyOn(global, 'fetch');
    timeoutSpy = jest.spyOn(global, 'setTimeout');
  });

  afterEach(() => {
    jest.useRealTimers();
    fetchSpy.mockRestore();
    timeoutSpy.mockRestore();
  });

  test('JSON response (with throttling and results cap)', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(mockDataJSON)  
    });
    timeoutSpy.mockImplementation(async (ms) => jest.advanceTimersByTime(ms));
    const client = new CustomClient(configJSON)
    expect(client.config.connectUrl).toBe(connectURL)
    expect(await client.connect()).toBe(true)
    //reconnect immediately
    expect (await client.connect()).toBe(true)
    //wait and reconnect
    jest.advanceTimersByTime(1500)
    expect(await client.connect()).toBe(true)

    const queryResponse = await client.query(inputQuery)
    expect(queryResponse.numberOfRecords).toBe(capped_results)
    expect(queryResponse.records[0].title).toBe(title)
    expect(client.getCatalogLink()).toBe(catalogURL + outputQuery)

  });

  test('XML wrapped in JSON', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(mockDataXML)    
    });
    const client = new CustomClient(configXML)
    expect(client.config.connectUrl).toBe(connectURL)
    expect(await client.connect()).toBe(true)
    //reconnect (no throttle)
    expect(await client.connect()).toBe(true)

    const queryResponse = await client.query(inputQuery)
    expect(queryResponse.numberOfRecords).toBe(result_count)
    expect(queryResponse.records[0]).toBe(xmlRecord)
    expect(client.getCatalogLink()).toBe(catalogURL + outputQuery)

    //empty results
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,  
      text: async () => '{"result_count":0}'
    });
    const queryResponseEmpty = await client.query(inputQuery)
    expect(queryResponseEmpty.numberOfRecords).toBe(0)
    expect(queryResponseEmpty.records).toHaveLength(0)
    
  })

  test('XML with namespaces', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => xmlRecordNS
    })    

    const clientNS = new CustomClient(configXMLNS)
    const queryResponseNS = await clientNS.query(inputQuery,1,50,false)
    expect(queryResponseNS.records[0]).toBe(xmlRecordNS)
  })

  test('failed query', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => JSON.stringify(mockDataEmpty)
    });
    const client = new CustomClient(configJSON)
    expect(await client.connect()).toBe(false)

    const queryResponse = await client.query(inputQuery)
    expect(queryResponse.numberOfRecords).toBe(0)
  })

  test('zero result query', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(mockDataEmpty)
    });
    const client = new CustomClient(configJSON)
    expect(await client.connect()).toBe(true)

    const queryResponse = await client.query(inputQuery)
    expect(queryResponse.numberOfRecords).toBe(0)
  })

  test('link query', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(mockDataJSON)
    });
    const client = new CustomClient(configJSON)
    expect(client.config.connectUrl).toBe(connectURL)
    expect(await client.connect()).toBe(true)

    const linkQueryResponse = await client.query(linkQuery)
    expect(linkQueryResponse.numberOfRecords).toBe(capped_results)
    expect(client.getCatalogLink()).toBe(catalogURL + outputQuery)
  });
  
});
