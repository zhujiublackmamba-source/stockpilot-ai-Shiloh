"""
Candidate stock universe for market scanner.
S&P 500 + NASDAQ 100 + popular ETFs (~600 symbols)
"""

SP500 = [
    "MMM","AOS","ABT","ABBV","ACN","ADBE","AMD","AES","AFL","A","APD","ABNB","AKAM","ALB",
    "ARE","ALGN","ALLE","LNT","ALL","GOOGL","GOOG","MO","AMZN","AMCR","AEE","AAL","AEP",
    "AXP","AIG","AMT","AWK","AMP","AME","AMGN","APH","ADI","ANSS","AON","APA","AAPL","AMAT",
    "APTV","ACGL","ADM","ANET","AJG","AIZ","T","ATO","ADSK","AZO","AVB","AVY","AXON","BKR",
    "BALL","BAC","BBWI","BAX","BDX","BRK.B","BBY","BIO","TECH","BIIB","BLK","BX","BA","BCR",
    "BKNG","BWA","BSX","BMY","AVGO","BR","BF.B","BLDR","BG","CDNS","CZR","CPT","CPB","COF",
    "CAH","KMX","CCL","CARR","CTLT","CAT","CBOE","CBRE","CDW","CE","COR","CNC","CNX","CDAY",
    "CF","CRL","SCHW","CHTR","CVX","CMG","CB","CHD","CI","CINF","CTAS","CSCO","C","CFG",
    "CLX","CME","CMS","KO","CTSH","CL","CMCSA","CMA","CAG","COP","ED","STZ","CEG","COO",
    "CPRT","GLW","CTVA","CSGP","COST","CTRA","CCI","CSX","CMI","CVS","DHI","DHR","DRI","DVA",
    "DAY","DE","DAL","XRAY","DVN","DXCM","FANG","DLR","DFS","DG","DLTR","D","DPZ","DOV",
    "DOW","DHI","DTE","DUK","DD","EMN","ETN","EBAY","ECL","EIX","EW","EA","ELV","LLY","EMR",
    "ENPH","ETR","EOG","EPAM","EQT","EFX","EQIX","EQR","ESS","EL","ETSY","EG","EVRG","ES",
    "EXC","EXPE","EXPD","EXR","XOM","FFIV","FDS","FICO","FAST","FRT","FDX","FIS","FITB",
    "FSLR","FE","FI","FMC","F","FTNT","FTV","FOXA","FOX","BEN","FCX","GRMN","IT","GEHC",
    "GEN","GNRC","GD","GE","GIS","GM","GPC","GILD","GL","GPN","GS","HAL","HIG","HAS","HCA",
    "PEAK","HSIC","HSY","HES","HPE","HLT","HOLX","HD","HON","HRL","HST","HWM","HPQ","HUBB",
    "HUM","HBAN","HII","IBM","IEX","IDXX","ITW","ILMN","INCY","IR","PODD","INTC","ICE","IFF",
    "IP","IPG","INTU","ISRG","IVZ","INVH","IQV","IRM","JBHT","JBL","JKHY","J","JNJ","JCI",
    "JPM","JNPR","K","KVUE","KDP","KEY","KEYS","KMB","KIM","KMI","KLAC","KHC","KR","LHX",
    "LH","LRCX","LW","LVS","LDOS","LEN","LNC","LIN","LYV","LKQ","LMT","L","LOW","LULU","LYB",
    "MTB","MRO","MPC","MKTX","MAR","MMC","MLM","MAS","MA","MTCH","MKC","MCD","MCK","MDT","MRK",
    "META","MET","MTD","MGM","MCHP","MU","MSFT","MAA","MRNA","MHK","MOH","TAP","MDLZ","MPWR",
    "MNST","MCO","MS","MOS","MSI","MSCI","NDAQ","NTAP","NFLX","NWL","NEM","NWSA","NWS","NEE",
    "NKE","NI","NDSN","NSC","NTRS","NOC","NCLH","NRG","NUE","NVDA","NVR","NXPI","ORLY","OXY",
    "ODFL","OMC","ON","OKE","ORCL","OTIS","PCAR","PKG","PANW","PH","PAYX","PAYC","PYPL","PNR",
    "PEP","PFE","PCG","PM","PSX","PNW","PXD","PNC","POOL","PPG","PPL","PFG","PG","PGR","PLD",
    "PRU","PEG","PTC","PSA","PHM","QRVO","PWR","QCOM","DGX","RL","RJF","RTX","O","REG","REGN",
    "RF","RSG","RMD","RVTY","ROK","ROL","ROP","ROST","RCL","SPGI","CRM","SBAC","SLB","STX",
    "SEE","SRE","NOW","SHW","SPG","SWKS","SJM","SNA","SOLV","SO","LUV","SWK","SBUX","STT",
    "STLD","STE","SYK","SYF","SNPS","SYY","TMUS","TROW","TTWO","TPR","TRGP","TGT","TEL","TDY",
    "TFX","TER","TSLA","TXN","TXT","TMO","TJX","TSCO","TT","TDG","TRV","TRMB","TFC","TYL",
    "TSN","USB","UBER","UDR","ULTA","UNP","UAL","UPS","URI","UNH","UHS","VLO","VTR","VRSN",
    "VRSK","VZ","VRTX","VFC","VTRS","VICI","V","VMC","WRB","GWW","WAB","WBA","WMT","DIS",
    "WBD","WM","WAT","WEC","WFC","WELL","WST","WDC","WY","WHR","WMB","WTW","WYNN","XEL","XYL",
    "YUM","ZBRA","ZBH","ZION","ZTS",
]

NASDAQ100 = [
    "ADBE","AMD","ABNB","GOOGL","GOOG","AMZN","AMGN","ADI","ANSS","AAPL","AMAT","ASML",
    "TEAM","ADSK","AZN","ATVI","AVGO","BIDU","BIIB","BKNG","CDNS","CHTR","CTAS","CSCO",
    "CCEP","CTSH","CMCSA","CPRT","CSGP","COST","CRWD","CSX","DDOG","DXCM","DLTR","DASH",
    "EA","EBAY","ENPH","EXC","FAST","FTNT","GEHC","GILD","HON","IDXX","ILMN","INTC","INTU",
    "ISRG","KDP","KLAC","KHC","LRCX","LCID","LULU","MAR","MRVL","MTCH","MU","MSFT","MRNA",
    "MDLZ","MNST","META","NFLX","NVDA","NXPI","ORLY","PANW","PAYX","PYPL","PEP","QCOM","REGN",
    "ROST","SGEN","SNPS","SBUX","TMUS","TSLA","TXN","VRSK","VRTX","WBA","WBD","WDAY","XEL","ZS","ZM",
]

POPULAR_ETFS = [
    "SPY","QQQ","IWM","DIA","VOO","VTI","GLD","SLV","TLT","HYG",
    "XLF","XLK","XLE","XLV","XLI","XLU","XLP","XLRE","XLB","XLC",
    "ARKK","ARKG","ARKW","ARKQ","ARKF",
    "SOXL","SOXS","TQQQ","SQQQ","SPXL","SPXS",
    "VGT","VHT","VFH","VDE","VAW","VPU","VNQ",
    "SMH","IBB","KRE","KBE","JETS","BOTZ",
    "USO","UNG","CORN","WEAT",
    "EEM","EWJ","EWZ","FXI","KWEB",
    "BIL","SHY","IEF","EDV","ZROZ",
]

HIGH_MOMENTUM = [
    "PLTR","SOFI","RIVN","NIO","COIN","MSTR","IONQ","RKLB","OPEN","HIMS",
    "SOUN","BBAI","AISP","RGTI","QBTS","QUBT","ACHR","JOBY","EVTOL","ASTS",
    "LUNR","RDW","HON","NBIS","DNA","GEVO","PLUG","FCEL","BE","HYLN",
    "SNAP","PINS","RDDT","HOOD","SOFI","AFRM","UPST","LC","AVLR","BILL",
]

# Combined unique set
ALL_CANDIDATES = list(dict.fromkeys(SP500 + NASDAQ100 + POPULAR_ETFS + HIGH_MOMENTUM))

# Remove duplicates and clean
ALL_CANDIDATES = [t.strip() for t in ALL_CANDIDATES if t.strip() and "." not in t]
ALL_CANDIDATES = list(dict.fromkeys(ALL_CANDIDATES))

if __name__ == "__main__":
    print(f"Total candidates: {len(ALL_CANDIDATES)}")
